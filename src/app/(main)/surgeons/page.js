import { SearchableSurgeonsWrapper } from "@/components/surgeonsPage/SearchableSurgeonsWrapper";
import InfoSectionLeft from "@/components/surgeonsPage/InfoSectionLeft";
import InfoSectionRight from "@/components/surgeonsPage/InfoSectionRight";
import Types from "@/components/surgeonsPage/Types";
import React, { Suspense } from "react";
import InfoSectionLefta from "@/components/surgeonsPage/infoSectionLefta";
import InfoSectionRightb from "@/components/surgeonsPage/infoSectionRightb";
import { JsonLd } from "@/components/seo/JsonLd";
import { seoLocations } from "@/lib/constants/seoLocations";
import { seoSubspecialties } from "@/lib/constants/seoSubspecialties";
import { LinkPillsSection } from "@/components/seo/LinkPillsSection";
import { SurgeonIndexSection } from "@/components/seo/SurgeonIndexSection";
import { getPublicDoctorLinks } from "@/lib/data/publicData";

// Daily, plus immediately on doctor mutations via revalidateDoctorContent(),
// so new profiles appear in the A to Z list straight away.
export const revalidate = 86400;

const SITE_URL =
  process.env.NEXT_PUBLIC_BASE_URL ||
  "https://www.bestorthopaedicsurgeon.com.au";

// Keyword map: "orthopaedic surgeon", the broadest search in the niche.
export const metadata = {
  title: { absolute: "Orthopaedic Surgeon Directory for Western Australia | BOS" },
  description:
    "Find the right orthopaedic surgeon in Western Australia. Browse every orthopaedic surgeon by specialty and suburb, and compare qualifications and reviews.",
  alternates: { canonical: "/surgeons" },
  // No per-page `openGraph` override (would drop the site-wide og:image).
};

const breadcrumbSchema = {
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
    {
      "@type": "ListItem",
      position: 2,
      name: "Surgeons",
      item: `${SITE_URL}/surgeons`,
    },
  ],
};

const SurgeonsPage = async () => {
  const doctorLinks = await getPublicDoctorLinks();

  return (
    <div className="container">
      <JsonLd data={breadcrumbSchema} />
      <Suspense fallback={<div>Loading Surgeons...</div>}>
        <SearchableSurgeonsWrapper />
      </Suspense>
      <InfoSectionLeft image={"/surgeons/info1.png"} />
      <InfoSectionRight image={"/surgeons/info2.png"} />
      <Types />
      <InfoSectionLefta image={"/surgeons/info3.png"} />
      <InfoSectionRightb image={"/surgeons/info4.png"} />

      {/* Polished internal-linking: browse by subspecialty and by location */}
      <LinkPillsSection
        title="Find the best orthopaedic surgeons by subspecialty"
        subtitle="Browse specialists by the part of the body or condition they treat."
        links={seoSubspecialties.map((s) => ({
          href: `/${s.slug}`,
          label: s.heading,
        }))}
      />
      <LinkPillsSection
        title="Find the best orthopaedic surgeons by location"
        subtitle="Browse orthopaedic surgeons across Perth and regional Western Australia."
        links={seoLocations.map((l) => ({
          href: `/best-orthopaedic-surgeons/${l.slug}`,
          label: `Best Orthopaedic Surgeons in ${l.name}`,
        }))}
      />
      <SurgeonIndexSection
        title="Every orthopaedic surgeon in the BOS directory"
        subtitle="All surgeon profiles on the platform, listed by surname."
        links={doctorLinks.map((d) => ({
          href: `/doctor/${d.slug}`,
          label: d.label,
        }))}
      />
    </div>
  );
};

export default SurgeonsPage;
