# Luma personal knowledge workflow (V2–V4)

These features extend the note library without introducing a separate copy of a note, a separate task database as the source of truth, or a Worker that fetches arbitrary websites. The original Resource and its version history remain authoritative.

## Boundaries

- V1: typed note properties, hierarchical tags and aliases; saved table, list and gallery views.
- V2: stable note/block links and reverse reference context; user-authored semantic relationships are distinct from the directory tree and the free-form annotation canvas. A rename/move does not rewrite identity.
- V3: one canonical daily note for a workspace civil date, templated quick capture, and unified tasks that update the original document block or table record. Recurrences must retain their origin and be idempotent; offline conflicts must be recoverable.
- V4: browser-side, explicit web clipping of a selection or article into a note; URL and origin metadata stay attached to the original note. Restricted clipper capability cannot grant account access or broader workspace reads.

## Shared interfaces and storage

Use the common HTTP v1, MCP and AI tool registry for business operations. Private account credential issuance/revocation stays outside the business registry; guest shares receive only their existing scoped projections. All writes carry the relevant expected revision/idempotency key and use the existing version, permissions and sync machinery. Derived indexes are disposable projections, never duplicate authoritative content. No periodic D1 polling or production schema migration is needed for the note features; any control-plane changes required by clipper authentication are documented separately.

See the individual feature documentation for implementation details and designs. The canonical architecture note is now [Luma 技术架构方案 v3.5.0](https://luma.bhwa233.com/#imp-f0da3f1ed9fcda0e8ab6ca4ec6fe0febb767eee80c9b14f4ab6f992929b95553). The implementation notes here await targeted block-level synchronization via Luma MCP; this branch merge does not update the live architecture note.

## Integration validation

The isolated Worker integration suite exercises a full chain: clip an original web passage, create the same dated note twice, capture a task, link the original passage by stable block ID, complete the task in its original note, move and rename the clipped source, and verify the reverse/outgoing reference, source metadata and query identity remain stable.
