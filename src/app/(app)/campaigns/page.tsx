import { redirect } from "next/navigation";

/** SMS campaigns moved into Marketing. */
export default function CampaignsPage() {
  redirect("/marketing/sms");
}
