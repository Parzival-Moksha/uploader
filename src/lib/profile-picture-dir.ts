// Where profile pictures live on disk (server only). The Oasis keeps them in public/avatars; the deployed Oasis sets
// OASIS_PROFILE_PICTURE_DIR to a folder in its own data, since its page tree is replaced on every release and a
// visitor's picture would be gone after the next one (the owner, 13 Dec: the picture stayed on the letter on the demo).
import path from 'path'

export function profilePictureDir(env: Record<string, string | undefined> = process.env): string {
  const set = env.OASIS_PROFILE_PICTURE_DIR?.trim()
  return set ? path.resolve(set) : path.join(process.cwd(), 'public', 'avatars')
}
