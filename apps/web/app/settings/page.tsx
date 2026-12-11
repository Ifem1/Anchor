import type { Metadata } from "next";
import { WorkspacePage } from "../workspace";

export const metadata: Metadata = { title: "Settings | Anchor" };

export default function SettingsPage() {
  return <WorkspacePage path="/settings" />;
}
