/** A readable file/folder caption; the complete path remains unchanged in the editable value and API. */
export function studioPathLabel(path: string): string {
  const parts = path.replace(/\\/g, '/').replace(/\/+$/, '').split('/')
  const name = parts.pop() ?? ''
  const parent = parts.pop()
  const folder = parent === '' ? '/' : parent && /^[a-z]:$/i.test(parent) ? `${parent}/` : parent
  return folder ? `${name} · ${folder}` : name
}
