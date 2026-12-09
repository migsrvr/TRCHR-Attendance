import type { Metadata } from "next";
import Link from "next/link";

import { PRIVACY_NOTICE_VERSION } from "@/lib/privacy";

export const metadata: Metadata = {
  title: "How your data is handled · Top Realty Attendance",
};

export const dynamic = "force-dynamic";

const H2 = "font-heading text-base font-bold uppercase leading-6 tracking-[0.01em]";
const LIST = "mt-2 list-disc space-y-1.5 pl-5";

export default function PrivacyPage() {
  const photoDays = Number(process.env.PHOTO_RETENTION_DAYS?.trim() || 90);

  return (
    <main className="mx-auto flex max-w-[640px] flex-col gap-5 px-5 py-8 text-sm leading-[22px] text-foreground">
      <header>
        <h1 className="font-heading text-2xl font-bold uppercase leading-8 tracking-[0.01em]">How your data is handled</h1>
        <p className="mt-2 text-muted-foreground">
          {`Top Realty uses this system to record intern attendance and calculate internship hours. Version ${PRIVACY_NOTICE_VERSION}.`}
        </p>
      </header>

      <section>
        <h2 className={H2}>What is collected</h2>
        <ul className={LIST}>
          <li>Your account: name, email, department, internship dates and required hours. Your password is stored only as a hash.</li>
          <li>At every scan: a selfie, a photo of the wall code when the camera can take one, and your location with its accuracy and time.</li>
          <li>At every scan: an identifier for the device you used (kept in a cookie) and its IP address.</li>
          <li>When you sign in: the IP address and browser type of that session.</li>
          <li>Correction requests: the times, reasons and replies you write.</li>
        </ul>
      </section>

      <section>
        <h2 className={H2}>Why</h2>
        <p className="mt-2">
          To confirm you were at the office, count your hours, and notice problems such as one device being used to scan for
          several people. The camera and location are only used while you scan.
        </p>
      </section>

      <section>
        <h2 className={H2}>Who can see it</h2>
        <ul className={LIST}>
          <li>Top Realty HR can see your records and scan photos. You can see your own attendance and corrections.</li>
          <li>The service is hosted by outside providers, with servers in the United States.</li>
          <li>
            The text of correction requests and replies may be sent to an outside AI service (TypeSafe Jev) for an advisory
            reading. A person in HR makes the decision.
          </li>
        </ul>
      </section>

      <section>
        <h2 className={H2}>How long it is kept</h2>
        <p className="mt-2">
          {`Scan photos are deleted after ${photoDays} days. Private backup copies of the database, including photos, are kept for about 4 more weeks. Attendance records, including scan locations and the audit history, are kept as the record of your internship hours.`}
        </p>
      </section>

      <section>
        <h2 className={H2}>Questions or corrections</h2>
        <p className="mt-2">Ask HR to see, correct or discuss the data held about you.</p>
      </section>

      <Link href="/sign-in" className="inline-flex min-h-11 items-center self-start font-semibold text-primary underline">
        Back to sign in
      </Link>
    </main>
  );
}
