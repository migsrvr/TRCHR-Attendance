import { DevModeBanner } from "@/components/shell/dev-mode-banner";
import { requirePageStaff } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function HrLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  await requirePageStaff("/hr");
  return (
    <div className="min-h-screen">
      <DevModeBanner />
      {children}
    </div>
  );
}
