import type { PricingPackage } from "@/lib/pricing-packages";
import { PLAN_FEATURES, type PlanModule } from "./plan-features";
import s from "./site.module.css";

const fmt = (cents: number) => (cents / 100).toLocaleString("en-KE");

/** Short column names for phones, where four full package names don't fit. */
const SHORT: Record<string, string> = {
  crm: "CRM",
  crm_payroll: "+Payroll",
  crm_accounting: "+Accounts",
  crm_accounting_payroll: "All three",
};

const has = (p: PricingPackage, m: PlanModule) => m === "all" || p.modules.includes(m);

/** Full feature-by-plan comparison under the pricing cards. A real table, so
 *  screen readers announce which plan each tick belongs to. */
export function PlanCompare({ packages, best }: { packages: PricingPackage[]; best: string }) {
  return (
    <section className={`${s.sec} ${s.secWhite}`} id="compare" aria-labelledby="compare-heading">
      <div className={s.wrap}>
        <div className={s.alsoHead} data-reveal>
          <h2 id="compare-heading" className={s.h2}>
            Compare every feature
          </h2>
          <p>Every plan includes CRM. Add Accounting, Payroll or both.</p>
        </div>

        <table className={s.pc}>
          <colgroup>
            <col className={s.pcFeatCol} />
            {packages.map((p) => (
              <col key={p.key} className={p.key === best ? s.pcBestCol : undefined} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className={s.pcCorner}>
                <span className={s.srOnly}>Feature</span>
              </th>
              {packages.map((p) => (
                <th key={p.key} scope="col" className={p.key === best ? s.pcBest : undefined}>
                  <span className={s.pcName}>
                    <span className={s.pcLong}>{p.label}</span>
                    <span className={s.pcShort} aria-hidden>
                      {SHORT[p.key] ?? p.label}
                    </span>
                  </span>
                  <span className={`${s.pcPrice} ${s.num}`}>
                    <span className={s.pcKsh}>KSh </span>
                    {fmt(p.amountCents)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          {PLAN_FEATURES.map((g) => (
            <tbody key={g.title}>
              <tr className={s.pcGroup}>
                <th scope="colgroup" colSpan={packages.length + 1}>
                  <span>{g.title}</span>
                  <small>{g.note}</small>
                </th>
              </tr>
              {g.rows.map(([name, detail]) => (
                <tr key={name}>
                  <th scope="row">
                    <span className={s.pcFeat}>{name}</span>
                    {detail && <span className={s.pcDetail}>{detail}</span>}
                  </th>
                  {packages.map((p) => (
                    <td key={p.key} className={p.key === best ? s.pcBest : undefined}>
                      {has(p, g.module) ? (
                        <span className={s.pcYes} role="img" aria-label="Included" />
                      ) : (
                        <span className={s.pcNo} role="img" aria-label="Not included" />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
          <tbody>
            <tr className={s.pcGroup}>
              <th scope="colgroup" colSpan={packages.length + 1}>
                <span>Price</span>
                <small>Pay once after your trial, by M-Pesa.</small>
              </th>
            </tr>
            <tr>
              <th scope="row">
                <span className={s.pcFeat}>One-time price, KSh</span>
              </th>
              {packages.map((p) => (
                <td key={p.key} className={`${s.num} ${s.pcVal} ${p.key === best ? s.pcBest : ""}`}>
                  {fmt(p.amountCents)}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">
                <span className={s.pcFeat}>Per staff member a month, KSh</span>
                <span className={s.pcDetail}>For everyone who logs in.</span>
              </th>
              {packages.map((p) => (
                <td key={p.key} className={`${s.num} ${s.pcVal} ${p.key === best ? s.pcBest : ""}`}>
                  1,000
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
