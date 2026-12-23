import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Dashboard } from "./client/dashboard.tsx";
import { SettingsScreen } from "./client/settings.tsx";
import { FOCUS_ARGUMENT_HINT, parseFocusArgs } from "./shared/focus.ts";
import { focusRpc } from "./shared/rpc.ts";

const SCREEN = "activity";

function ActivityItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return <SidebarRow icon="Activity" active={currentScreen?.screenId === SCREEN} onPress={() => openScreen({ screenId: SCREEN })} />;
}

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addSlashCommand({
      name: "focus",
      description: "Record a focus period in the activity journal",
      argumentHint: FOCUS_ARGUMENT_HINT,
      context: "workspace",
      onSubmit({ args, rpc, workspace }) {
        const parsed = parseFocusArgs(args);
        // Thrown synchronously, so Paseo shows it as a toast; an RPC rejection reaches the same toast.
        if ("error" in parsed) throw new Error(parsed.error);
        return rpc(focusRpc, { ...parsed, workspaceId: workspace.id }).then(() => undefined);
      },
    }),
    client.addScreen({ id: SCREEN, title: "Activity", Component: Dashboard }),
    client.addSidebarHeaderItem({ id: SCREEN, title: "Activity", Component: ActivityItem }),
    client.addCommandCenterItem({
      id: "open-activity",
      title: "Open activity journal",
      icon: "Activity",
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: SCREEN });
      },
    }),
    client.addSettingsScreen({ id: "journal", title: "Journal", icon: "Settings", Component: SettingsScreen }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
