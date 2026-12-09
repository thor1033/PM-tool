import Image from "next/image";
import Link from "next/link";
import { requireAuthContext } from "@/lib/auth/context";
import { UserMenu } from "@/components/app/user-menu";
import { signOutAction } from "./actions";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await requireAuthContext();

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-background/85 sticky top-0 z-30 flex h-16 items-center justify-between border-b px-5 backdrop-blur">
        <Link href="/projects" className="flex items-center gap-2.5">
          {/* The design system's product lockup: the mark beside the product
              name. The black disc vanishes on a dark ground, so dark mode
              swaps to the paper version. */}
          <Image src="/brand/teqneo-mark.svg" alt="" width={36} height={24} className="dark:hidden" priority />
          <Image src="/brand/teqneo-mark-paper.svg" alt="" width={36} height={24} className="hidden dark:block" />
          <span className="font-serif-display text-[19px] leading-none font-semibold tracking-tight">
            Teqneo Projects
          </span>
          <span className="text-muted-foreground hidden text-sm font-normal sm:inline">
            / {ctx.orgName}
          </span>
        </Link>
        <UserMenu
          name={ctx.name}
          email={ctx.email}
          orgName={ctx.orgName}
          signOutAction={signOutAction}
        />
      </header>
      <div className="flex-1">{children}</div>
    </div>
  );
}
