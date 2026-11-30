import { redirect } from "next/navigation";

export default async function Workstation({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const { mode } = await searchParams;
  redirect(mode === "demo" ? "/simulate" : mode === "live" ? "/strategies?source=wallet" : "/strategies");
}
