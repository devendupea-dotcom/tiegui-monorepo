// Conflicts and server/transport failures cannot establish whether a write committed.
export function isDefinitiveFieldNoteSaveRejection(status: number): boolean {
  return [400, 401, 403, 404, 422].includes(status);
}
