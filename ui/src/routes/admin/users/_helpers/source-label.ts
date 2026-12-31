import type { AdminUser } from "../types";

// The same words Dagnet's People pages use for how an account signs in.
const SOURCE_LABEL: Record<AdminUser["authenticationSources"][number], string> =
  {
    password: "Password",
    trusted_proxy: "Trusted proxy",
  };

export function sourceLabel(user: AdminUser): string {
  if (user.authenticationSources.length === 0) return "No sign-in";
  return user.authenticationSources
    .map((source) => SOURCE_LABEL[source])
    .join(" + ");
}
