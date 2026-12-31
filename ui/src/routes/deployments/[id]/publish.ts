import { base } from "$app/paths";
import { goto } from "$app/navigation";
import { publishDeployment } from "$lib/api/main/deployments/publish-deployment";
import { refreshDeployments } from "$lib/api/main/project/refresh-deployments";

/**
 * Promotes or rolls back a deployment, rereads the deployment list, then opens the run it started.
 * Stops quietly once `stillWanted` says the page has moved on to another request.
 */
export async function publishAndOpenRun(
  deploymentId: string,
  action: "promote" | "rollback",
  stillWanted: () => boolean,
): Promise<void> {
  const result: Awaited<ReturnType<typeof publishDeployment>> =
    await publishDeployment(deploymentId, action);
  if (!stillWanted()) return;
  await refreshDeployments();
  if (!stillWanted()) return;
  await goto(`${base}/runs/${result.invocationId}`);
}
