// Set to false to let every signed-in user host a room.
const OWNER_ONLY = true;

export function canCreate(email: string) {
  return (
    !OWNER_ONLY ||
    (!!process.env.BEEF_OWNER_EMAIL &&
      email.toLowerCase() === process.env.BEEF_OWNER_EMAIL.trim().toLowerCase())
  );
}
