// Only committed assets belong in the workspace sync stream.
export function stageAsset(sql: SqlStorage, id: string) {
  sql.exec(
    "INSERT OR IGNORE INTO pending_attachments SELECT ? WHERE NOT EXISTS (SELECT 1 FROM attachments WHERE id=?)",
    id,
    id,
  );
}

export function commitAsset(sql: SqlStorage, id: string) {
  sql.exec("INSERT OR IGNORE INTO attachments VALUES(?)", id);
  sql.exec("DELETE FROM pending_attachments WHERE id=?", id);
}
