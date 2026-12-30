import ts from 'typescript'

const RELATIVE_CJS_SPECIFIER = /^\.\.?\/.*\.cjs$/

function isIdentifierNamed(node, name) {
  return Boolean(node) && ts.isIdentifier(node) && node.text === name
}

function isPropertyAccessNamed(node, objectName, propertyName) {
  return (
    Boolean(node) &&
    ts.isPropertyAccessExpression(node) &&
    isIdentifierNamed(node.expression, objectName) &&
    node.name.text === propertyName
  )
}

function isRequireCallee(node) {
  return isIdentifierNamed(node, 'require') || isPropertyAccessNamed(node, 'module', 'require')
}

function isModuleExportsReference(node) {
  return isPropertyAccessNamed(node, 'module', 'exports')
}

function collectBindingNames(nameNode, target) {
  if (ts.isIdentifier(nameNode)) {
    target.add(nameNode.text)
    return
  }
  if (ts.isObjectBindingPattern(nameNode)) {
    for (const element of nameNode.elements) {
      collectBindingNames(element.name, target)
    }
    return
  }
  if (ts.isArrayBindingPattern(nameNode)) {
    for (const element of nameNode.elements) {
      if (ts.isBindingElement(element)) {
        collectBindingNames(element.name, target)
      }
    }
  }
}

function collectImportDeclarationNames(stmt, target) {
  const clause = stmt.importClause
  if (!clause) return
  if (clause.name) {
    target.add(clause.name.text)
  }
  const bindings = clause.namedBindings
  if (!bindings) return
  if (ts.isNamespaceImport(bindings)) {
    target.add(bindings.name.text)
  } else if (ts.isNamedImports(bindings)) {
    for (const element of bindings.elements) {
      target.add(element.name.text)
    }
  }
}

function isAssignmentOperator(kind) {
  return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment
}

function scopeShadowsIdentifier(node, name) {
  if (ts.isFunctionLike(node) && node.parameters) {
    const paramNames = new Set()
    for (const param of node.parameters) collectBindingNames(param.name, paramNames)
    if (paramNames.has(name)) return true
  }
  const bodyStatements = ts.isBlock(node)
    ? node.statements
    : ts.isFunctionLike(node) && node.body && ts.isBlock(node.body)
      ? node.body.statements
      : null
  if (!bodyStatements) return false
  const localNames = new Set()
  for (const stmt of bodyStatements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name) localNames.add(stmt.name.text)
    else if (ts.isClassDeclaration(stmt) && stmt.name) localNames.add(stmt.name.text)
    else if (ts.isVariableStatement(stmt)) {
      for (const declaration of stmt.declarationList.declarations) {
        collectBindingNames(declaration.name, localNames)
      }
    }
  }
  return localNames.has(name)
}

function parseRequireStatement(stmt, id) {
  if (!ts.isVariableStatement(stmt)) return null
  const declarations = stmt.declarationList.declarations
  if (declarations.length !== 1) return null

  const declaration = declarations[0]
  if (!declaration.initializer || !ts.isCallExpression(declaration.initializer)) return null
  if (!isRequireCallee(declaration.initializer.expression)) return null

  if (!ts.isObjectBindingPattern(declaration.name) || declaration.name.elements.length === 0) {
    throw new Error(`Unsupported CommonJS require binding in ${id}: only non-empty destructured object imports are supported`)
  }

  const args = declaration.initializer.arguments
  if (args.length !== 1 || !ts.isStringLiteral(args[0])) {
    throw new Error(`Unsupported CommonJS require specifier in ${id}: expected a single string literal`)
  }

  const specifier = args[0].text
  if (!RELATIVE_CJS_SPECIFIER.test(specifier)) {
    throw new Error(`Unsupported CommonJS require specifier "${specifier}" in ${id}: only relative .cjs modules are supported`)
  }

  const seenLocals = new Set()
  const bindings = []
  for (const element of declaration.name.elements) {
    if (element.dotDotDotToken) {
      throw new Error(`Unsupported CommonJS require rest binding in ${id}`)
    }
    if (element.initializer) {
      throw new Error(`Unsupported CommonJS require default binding in ${id}`)
    }
    if (!ts.isIdentifier(element.name)) {
      throw new Error(`Unsupported CommonJS nested require binding in ${id}`)
    }
    if (element.propertyName && !ts.isIdentifier(element.propertyName)) {
      throw new Error(`Unsupported CommonJS computed require binding in ${id}`)
    }
    const localName = element.name.text
    const importedName = element.propertyName ? element.propertyName.text : localName
    if (seenLocals.has(localName)) {
      throw new Error(`Duplicate imported binding "${localName}" in ${id}`)
    }
    seenLocals.add(localName)
    bindings.push({ importedName, localName })
  }

  const renderedBindings = bindings
    .map(({ importedName, localName }) => (importedName === localName ? localName : `${importedName} as ${localName}`))
    .join(', ')

  return {
    start: stmt.getStart(stmt.getSourceFile()),
    end: stmt.getEnd(),
    text: `import { ${renderedBindings} } from ${JSON.stringify(specifier)}`,
    localNames: [...seenLocals],
    node: stmt,
  }
}

function parseModuleExportsStatement(stmt, id) {
  if (!ts.isExpressionStatement(stmt)) return null
  const expr = stmt.expression
  if (!ts.isBinaryExpression(expr) || expr.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return null
  if (!isModuleExportsReference(expr.left)) return null

  if (!ts.isObjectLiteralExpression(expr.right) || expr.right.properties.length === 0) {
    throw new Error(`Unsupported CommonJS module.exports in ${id}: expected a non-empty object literal`)
  }

  const seenNames = new Set()
  const names = []
  for (const property of expr.right.properties) {
    if (!ts.isShorthandPropertyAssignment(property) || property.objectAssignmentInitializer) {
      throw new Error(`Unsupported CommonJS export property in ${id}: only shorthand identifier exports are supported`)
    }
    const name = property.name.text
    if (seenNames.has(name)) {
      throw new Error(`Duplicate exported binding "${name}" in ${id}`)
    }
    seenNames.add(name)
    names.push(name)
  }

  const renderedNames = names.join(', ')
  return {
    start: stmt.getStart(stmt.getSourceFile()),
    end: stmt.getEnd(),
    text: `export { ${renderedNames} }\nexport default { ${renderedNames} }`,
    exportedNames: names,
    node: stmt,
  }
}

function findUnsupportedCommonJs(sourceFile, handledNodes, id, initiallyShadowedExports = false) {
  function visit(node, exportsShadowed) {
    if (handledNodes.has(node)) return

    const nextExportsShadowed = exportsShadowed || scopeShadowsIdentifier(node, 'exports')

    if (isPropertyAccessNamed(node, 'module', 'exports')) {
      throw new Error(`Unsupported CommonJS syntax (module.exports) in ${id}`)
    }
    if (isPropertyAccessNamed(node, 'module', 'require')) {
      throw new Error(`Unsupported CommonJS syntax (module.require) in ${id}`)
    }
    if (
      ts.isElementAccessExpression(node) &&
      isIdentifierNamed(node.expression, 'module') &&
      ts.isStringLiteral(node.argumentExpression) &&
      (node.argumentExpression.text === 'exports' || node.argumentExpression.text === 'require')
    ) {
      throw new Error(`Unsupported CommonJS syntax (module['${node.argumentExpression.text}']) in ${id}`)
    }
    if (ts.isCallExpression(node) && isRequireCallee(node.expression)) {
      throw new Error(`Unsupported CommonJS syntax (require) in ${id}`)
    }
    if (!nextExportsShadowed) {
      if (ts.isBinaryExpression(node) && isAssignmentOperator(node.operatorToken.kind) && isIdentifierNamed(node.left, 'exports')) {
        throw new Error(`Unsupported CommonJS syntax (exports assignment) in ${id}`)
      }
      if (ts.isPropertyAccessExpression(node) && isIdentifierNamed(node.expression, 'exports')) {
        throw new Error(`Unsupported CommonJS syntax (exports.${node.name.text}) in ${id}`)
      }
      if (ts.isElementAccessExpression(node) && isIdentifierNamed(node.expression, 'exports')) {
        throw new Error(`Unsupported CommonJS syntax (exports[...]) in ${id}`)
      }
    }

    ts.forEachChild(node, (child) => visit(child, nextExportsShadowed))
  }

  visit(sourceFile, initiallyShadowedExports)
}

export function transformSrcCjsToEsm(code, id) {
  const sourceFile = ts.createSourceFile(id, code, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS)
  const diagnostics = sourceFile.parseDiagnostics ?? []
  if (diagnostics.length > 0) {
    const message = ts.flattenDiagnosticMessageText(diagnostics[0].messageText, '\n')
    throw new Error(`Failed to parse ${id}: ${message}`)
  }

  const handledNodes = new Set()
  const edits = []
  const existingDeclaredTopLevel = new Set()
  const requireEdits = []
  const exportEdits = []

  for (const stmt of sourceFile.statements) {
    const requireEdit = parseRequireStatement(stmt, id)
    if (requireEdit) {
      handledNodes.add(requireEdit.node)
      edits.push(requireEdit)
      requireEdits.push(requireEdit)
      continue
    }

    const exportEdit = parseModuleExportsStatement(stmt, id)
    if (exportEdit) {
      handledNodes.add(exportEdit.node)
      edits.push(exportEdit)
      exportEdits.push(exportEdit)
      continue
    }

    if (ts.isImportDeclaration(stmt)) {
      collectImportDeclarationNames(stmt, existingDeclaredTopLevel)
    } else if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      existingDeclaredTopLevel.add(stmt.name.text)
    } else if (ts.isClassDeclaration(stmt) && stmt.name) {
      existingDeclaredTopLevel.add(stmt.name.text)
    } else if (ts.isVariableStatement(stmt)) {
      for (const declaration of stmt.declarationList.declarations) {
        collectBindingNames(declaration.name, existingDeclaredTopLevel)
      }
    }
  }

  const declaredTopLevel = new Set(existingDeclaredTopLevel)
  const requireLocalNames = new Set()
  for (const requireEdit of requireEdits) {
    for (const localName of requireEdit.localNames) {
      if (requireLocalNames.has(localName)) {
        throw new Error(`Duplicate imported binding "${localName}" in ${id}`)
      }
      if (existingDeclaredTopLevel.has(localName)) {
        throw new Error(`Duplicate declaration "${localName}" in ${id}: require binding collides with an existing top-level declaration`)
      }
      requireLocalNames.add(localName)
      declaredTopLevel.add(localName)
    }
  }

  if (exportEdits.length > 1) {
    throw new Error(`Multiple module.exports assignments are not supported in ${id}`)
  }

  findUnsupportedCommonJs(sourceFile, handledNodes, id, declaredTopLevel.has('exports'))

  for (const exportEdit of exportEdits) {
    for (const exportedName of exportEdit.exportedNames) {
      if (!declaredTopLevel.has(exportedName)) {
        throw new Error(`Exported binding "${exportedName}" is not declared at top level in ${id}`)
      }
    }
  }

  if (edits.length === 0) return code

  let result = code
  for (const edit of edits.sort((left, right) => right.start - left.start)) {
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end)
  }
  return result
}
