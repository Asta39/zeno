import { SiteShell } from "@/components/site/SiteShell";
import { LegalSwitch } from "@/components/site/LegalSwitch";
import s from "@/components/site/site.module.css";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <SiteShell>
      <article className={s.legal}>
        <LegalSwitch />
        {children}
      </article>
    </SiteShell>
  );
}
