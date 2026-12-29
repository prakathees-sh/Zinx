export type SourceEntityType = 'track' | 'album' | 'artist' | 'playlist'

/** A source-local entity ID paired with its owning registered source ID. */
export interface SourceEntityReference<T extends SourceEntityType = SourceEntityType> {
  readonly entityType: T
  readonly sourceId: string
  readonly id: string
}

export const ENTITY_TYPES: readonly SourceEntityType[]

export function isValidSourceId(value: unknown): value is string
export function isValidEntityId(value: unknown): value is string
export function assertSourceEntityReference(reference: unknown): SourceEntityReference
export function createSourceEntityReference<T extends SourceEntityType>(sourceId: string, id: string, entityType: T): SourceEntityReference<T>
/** JSON tuple format: [entityType, sourceId, entityId]. */
export function serializeSourceEntityReference(reference: SourceEntityReference): string
/** Compares entityType, then sourceId, then raw ID using deterministic code-unit ordering. */
export function compareSourceEntityReferences(left: SourceEntityReference, right: SourceEntityReference): -1 | 0 | 1
/** True only when entityType, sourceId, and raw ID all match. */
export function sameSourceEntity(left: SourceEntityReference, right: SourceEntityReference): boolean
