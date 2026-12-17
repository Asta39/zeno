import { redirect } from "next/navigation";
import { getAccess } from "./access";

/** Page guard: redirects to login if signed out, home if module not allowed. */
export async function requirePerm(key: string) {
  const access = await getAccess();
  if (!access) redirect("/login");
  if (!access.perms.has(key)) redirect("/home");
  return access;
}

/** Page guard for pages any of several permissions can open: redirects to
 *  login if signed out, home if none of `keys` is held. */
export async function requireAnyPerm(keys: string[]) {
  const access = await getAccess();
  if (!access) redirect("/login");
  if (!keys.some((k) => access.perms.has(k))) redirect("/home");
  return access;
}
