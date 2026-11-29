/**
 * @file Chooses which tools the agent sees. Tools follow the logged-in
 * role: visitors get the read-only catalog and Builder, clients add cart,
 * saved builds and orders, administrators get management tools instead.
 * The set is replaced when the user logs in or out.
 */
import { accountTools } from "./account";
import { adminTools } from "./admin";
import { builderReadTools, builderShopperTools } from "./builder";
import { cartTools } from "./cart";
import { catalogTools } from "./catalog";
import { getSession, openPageTool } from "./session";

/**
 * Role of a session.
 * @param {{ type?: string } | null | undefined} user Logged-in user, if any.
 * @returns {"guest" | "user" | "admin"}
 */
export function roleOf(user) {
  if (!user) return "guest";
  return user.type === "admin" ? "admin" : "user";
}

/**
 * Tools available to a role.
 * @param {"guest" | "user" | "admin"} role Role of the session.
 * @returns {object[]} Tool definitions.
 */
export function toolsForRole(role) {
  if (role === "admin") return [getSession, openPageTool(role), ...catalogTools, ...adminTools];
  const shopper = [getSession, openPageTool(role), ...catalogTools, ...builderReadTools, ...builderShopperTools];
  return role === "user" ? [...shopper, ...cartTools, ...accountTools] : shopper;
}
