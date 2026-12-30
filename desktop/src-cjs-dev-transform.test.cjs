const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

let transformSrcCjsToEsm

test.before(async () => {
  ;({ transformSrcCjsToEsm } = await import('../scripts/srcCjsDevTransform.mjs'))
})

test('transforms existing renderer CJS import and export patterns', () => {
  const rendererIdentityPath = path.resolve(__dirname, '../src/library/rendererIdentity.cjs')
  const rendererIdentityCode = fs.readFileSync(rendererIdentityPath, 'utf8')
  const transformed = transformSrcCjsToEsm(rendererIdentityCode, rendererIdentityPath)

  assert.match(transformed, /import \{ createSourceEntityReference, serializeSourceEntityReference \} from "\.\/sourceIdentity\.cjs"/)
  assert.match(transformed, /export \{ MOCK_LIBRARY_SOURCE_ID, getAlbumIdentityKey,/)
  assert.match(transformed, /export default \{ MOCK_LIBRARY_SOURCE_ID, getAlbumIdentityKey,/)
  assert.doesNotMatch(transformed, /\bmodule\.(?:require|exports)\b/)

  const searchPath = path.resolve(__dirname, '../src/library/search.cjs')
  const searchTransformed = transformSrcCjsToEsm(fs.readFileSync(searchPath, 'utf8'), searchPath)
  assert.match(searchTransformed, /export \{ searchTracks \}/)
  assert.match(searchTransformed, /export default \{ searchTracks \}/)
})

test('transforms aliased destructured imports and multiple bindings', () => {
  const source = [
    "const { alpha, beta: renamedBeta, gamma: renamedGamma } = module.require('./dep.cjs')",
    "const { one, two } = require('../other.cjs')",
    'function run() { return [alpha, renamedBeta, renamedGamma, one, two] }',
    'module.exports = { run, alpha }',
  ].join('\n')

  const transformed = transformSrcCjsToEsm(source, '/repo/src/sample.cjs')
  assert.match(transformed, /import \{ alpha, beta as renamedBeta, gamma as renamedGamma \} from "\.\/dep\.cjs"/)
  assert.match(transformed, /import \{ one, two \} from "\.\.\/other\.cjs"/)
  assert.match(transformed, /export \{ run, alpha \}/)
  assert.match(transformed, /export default \{ run, alpha \}/)
})

test('ignores CommonJS-looking text inside comments and strings', () => {
  const source = [
    '// module.exports = { fake }',
    '/* const { x } = module.require("./fake.cjs") */',
    'const sample1 = "module.exports = { nope }"',
    "const sample2 = 'require(\"./nope.cjs\")'",
    'const sample3 = `module.require("./nope.cjs")`',
    'function getSamples() { return [sample1, sample2, sample3] }',
    'module.exports = { getSamples }',
  ].join('\n')

  const transformed = transformSrcCjsToEsm(source, '/repo/src/comments.cjs')
  assert.ok(transformed.includes('// module.exports = { fake }'))
  assert.ok(transformed.includes('/* const { x } = module.require("./fake.cjs") */'))
  assert.ok(transformed.includes('const sample1 = "module.exports = { nope }"'))
  assert.ok(transformed.includes("const sample2 = 'require(\"./nope.cjs\")'"))
  assert.ok(transformed.includes('const sample3 = `module.require("./nope.cjs")`'))
  assert.match(transformed, /export \{ getSamples \}/)
})

test('rejects unsupported CommonJS syntax clearly', () => {
  const unsupportedCases = [
    ['non-destructured require', "const dep = require('./dep.cjs')", /non-empty destructured object imports/],
    ['non-relative specifier', "const { a } = require('node:fs')", /only relative \.cjs modules/],
    ['rest binding', "const { a, ...rest } = require('./dep.cjs')", /rest binding/],
    ['default binding', "const { a = 1 } = require('./dep.cjs')", /default binding/],
    ['nested binding', "const { a: { b } } = require('./dep.cjs')", /nested require binding/],
    ['exports property assignment', 'exports.foo = 1', /exports\.foo/],
    ['module.exports property assignment', 'module.exports.foo = 1', /module\.exports/],
    ['bracket module exports', "module['exports'] = {}", /module\['exports'\]/],
    ['inline require call', "function load() { return require('./dep.cjs') }", /Unsupported CommonJS syntax \(require\)/],
    ['empty exports object', 'module.exports = {}', /non-empty object literal/],
    ['non-shorthand export property', 'const a = 1\nmodule.exports = { b: a }', /only shorthand identifier exports/],
    ['multiple module.exports', 'const a = 1\nmodule.exports = { a }\nmodule.exports = { a }', /Multiple module\.exports/],
  ]

  for (const [label, code, pattern] of unsupportedCases) {
    assert.throws(() => transformSrcCjsToEsm(code, `/repo/src/${label}.cjs`), pattern, `Expected failure for: ${label}`)
  }
})

test('rejects invalid, duplicate, or undeclared import and export bindings', () => {
  assert.throws(
    () => transformSrcCjsToEsm('const declared = 1\nmodule.exports = { declared, missing }', '/repo/src/undeclared.cjs'),
    /Exported binding "missing" is not declared at top level/,
  )
  assert.throws(
    () => transformSrcCjsToEsm('const a = 1\nmodule.exports = { a, a }', '/repo/src/dup-export.cjs'),
    /Duplicate exported binding "a"/,
  )
  assert.throws(
    () => transformSrcCjsToEsm("const { a, b: a } = require('./dep.cjs')", '/repo/src/dup-import.cjs'),
    /Duplicate imported binding "a"/,
  )
})

test('allows existing top-level ESM imports to be re-exported via module.exports', () => {
  const source = [
    "import defaultValue from './default.mjs'",
    "import { namedValue, original as aliasedValue } from './named.mjs'",
    "import * as namespaceValue from './ns.mjs'",
    'module.exports = { defaultValue, namedValue, aliasedValue, namespaceValue }',
  ].join('\n')

  const transformed = transformSrcCjsToEsm(source, '/repo/src/reexport.cjs')
  assert.match(transformed, /export \{ defaultValue, namedValue, aliasedValue, namespaceValue \}/)
  assert.match(transformed, /export default \{ defaultValue, namedValue, aliasedValue, namespaceValue \}/)
})

test('rejects duplicate declarations across separate require statements and existing bindings', () => {
  assert.throws(
    () =>
      transformSrcCjsToEsm(
        "const { shared } = require('./a.cjs')\nconst { shared } = require('./b.cjs')\nmodule.exports = { shared }",
        '/repo/src/dup-across.cjs',
      ),
    /Duplicate imported binding "shared"/,
  )
  assert.throws(
    () =>
      transformSrcCjsToEsm(
        "const { item } = require('./a.cjs')\nfunction item() {}\nmodule.exports = { item }",
        '/repo/src/collide-fn.cjs',
      ),
    /Duplicate declaration "item"/,
  )
  assert.throws(
    () =>
      transformSrcCjsToEsm(
        "import { item } from './a.mjs'\nconst { item } = require('./b.cjs')\nmodule.exports = { item }",
        '/repo/src/collide-import.cjs',
      ),
    /Duplicate declaration "item"/,
  )
})

test('rejects bare and computed exports assignments without flagging local variables or properties', () => {
  assert.throws(
    () => transformSrcCjsToEsm('exports = { foo: 1 }', '/repo/src/bare-exports.cjs'),
    /Unsupported CommonJS syntax \(exports assignment\)/,
  )
  assert.throws(
    () => transformSrcCjsToEsm("exports['foo'] = 1", '/repo/src/computed-exports.cjs'),
    /Unsupported CommonJS syntax \(exports\[\.\.\.\]\)/,
  )

  const benign = [
    'const obj = { exports: 1 }',
    'obj.exports = 2',
    'function makeExports() { const exports = {}; exports.foo = 1; return exports }',
    'module.exports = { makeExports, obj }',
  ].join('\n')
  const transformed = transformSrcCjsToEsm(benign, '/repo/src/benign.cjs')
  assert.match(transformed, /export \{ makeExports, obj \}/)
})

test('allows top-level declarations and imports named exports while rejecting unshadowed usage', () => {
  const topLevelConst = [
    'const exports = {}',
    'exports.foo = 1',
    "exports['bar'] = 2",
    'module.exports = { exports }',
  ].join('\n')
  assert.match(transformSrcCjsToEsm(topLevelConst, '/repo/src/top-const-exports.cjs'), /export \{ exports \}/)

  const topLevelLet = [
    'let exports',
    'exports = { foo: 1 }',
    'module.exports = { exports }',
  ].join('\n')
  assert.match(transformSrcCjsToEsm(topLevelLet, '/repo/src/top-let-exports.cjs'), /export \{ exports \}/)

  const topLevelImport = [
    "import { exports } from './data.mjs'",
    'const value = exports.foo',
    'module.exports = { value }',
  ].join('\n')
  assert.match(transformSrcCjsToEsm(topLevelImport, '/repo/src/top-import-exports.cjs'), /export \{ value \}/)

  assert.throws(
    () => transformSrcCjsToEsm('exports = { foo: 1 }', '/repo/src/unshadowed-assign.cjs'),
    /Unsupported CommonJS syntax \(exports assignment\)/,
  )
  assert.throws(
    () => transformSrcCjsToEsm('exports.foo = 1', '/repo/src/unshadowed-prop.cjs'),
    /Unsupported CommonJS syntax \(exports\.foo\)/,
  )
})

test('rejects malformed JavaScript with file ID and parse diagnostic', () => {
  assert.throws(
    () => transformSrcCjsToEsm('const = ;', '/repo/src/broken.cjs'),
    (error) => {
      assert.match(error.message, /Failed to parse \/repo\/src\/broken\.cjs:/)
      assert.match(error.message, /Variable declaration expected/)
      return true
    },
  )
})
