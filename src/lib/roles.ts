/**
 * Bot team roles and granular permissions, shared by the SQLite layer, the
 * server functions and the editor UI.
 *
 * - `owner` is the bot's creator and always has every permission.
 * - `editor` can change the bot's flow and gets the granular permissions the
 *   owner ticked when inviting them (host, secrets, invite, data, publish).
 * - `viewer` can only read the project: no editing, hosting, secrets, invites,
 *   bot data or publishing.
 */

export type BotRole = "owner" | "editor" | "viewer";

/** Roles a collaborator (or an invite) can have. */
export type CollaboratorRole = Exclude<BotRole, "owner">;

export type BotPermissions = {
  /** Start/stop the hosted bot. */
  host: boolean;
  /** Create, replace and delete stored secrets. */
  secrets: boolean;
  /** Invite and cancel invites for new co-authors. */
  invite: boolean;
  /** Read the bot database: tables, rows and CSV exports. */
  data: boolean;
  /** Submit a template to the public marketplace. */
  publish: boolean;
};

/** Capabilities checked by the server: flow editing plus the granular grants. */
export type BotCapability = "edit" | keyof BotPermissions;

export const OWNER_PERMISSIONS: BotPermissions = {
  host: true,
  secrets: true,
  invite: true,
  data: true,
  publish: true,
};
export const NO_PERMISSIONS: BotPermissions = {
  host: false,
  secrets: false,
  invite: false,
  data: false,
  publish: false,
};

/** Invite lifetimes offered in the invite form, in days. */
export const INVITE_TTL_DAYS = [1, 7, 30] as const;
export const DEFAULT_INVITE_TTL_DAYS = 7;

export function parseCollaboratorRole(input: unknown): CollaboratorRole {
  return input === "viewer" ? "viewer" : "editor";
}

/** Reads the permission booleans, treating anything else as false. */
export function parsePermissions(input: unknown): BotPermissions {
  const i = input as Partial<Record<keyof BotPermissions, unknown>> | null | undefined;
  return {
    host: i?.host === true,
    secrets: i?.secrets === true,
    invite: i?.invite === true,
    data: i?.data === true,
    publish: i?.publish === true,
  };
}

/** Permissions an invite may grant: viewers never get any; editors keep their own. */
export function invitePermissions(
  role: CollaboratorRole,
  permissions: BotPermissions,
): BotPermissions {
  return role === "viewer" ? NO_PERMISSIONS : permissions;
}

/** Effective permissions for a member, inheriting the role defaults. */
export function effectivePermissions(
  role: BotRole,
  permissions?: BotPermissions | null,
): BotPermissions {
  if (role === "owner") return OWNER_PERMISSIONS;
  if (role === "viewer") return NO_PERMISSIONS;
  return permissions ?? NO_PERMISSIONS;
}

export function parseInviteTtlDays(input: unknown): number {
  return (INVITE_TTL_DAYS as readonly number[]).includes(Number(input))
    ? Number(input)
    : DEFAULT_INVITE_TTL_DAYS;
}

/** Grants only what the limiting permission set already has. */
export function limitPermissions(requested: BotPermissions, limit: BotPermissions): BotPermissions {
  return {
    host: requested.host && limit.host,
    secrets: requested.secrets && limit.secrets,
    invite: requested.invite && limit.invite,
    data: requested.data && limit.data,
    publish: requested.publish && limit.publish,
  };
}

export function hasAnyPermission(permissions: BotPermissions): boolean {
  return (
    permissions.host ||
    permissions.secrets ||
    permissions.invite ||
    permissions.data ||
    permissions.publish
  );
}
