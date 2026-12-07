import { HeroBanner } from "@/components/home/HeroBanner";
import { ScrollTranslateY } from "@/components/home/ScrollTranslateY";
import { FeaturedProductsDialog } from "@/components/products/FeaturedProductsDialog";
import { ProductGrid } from "@/components/products/ProductGrid";
import { shell } from "@/lib/design";
import {
  getActiveCountries,
  getCountryByCode,
  getSelectedCountryCode,
} from "@/lib/country";
import { getDefaultCountryCode } from "@/lib/country/constants";
import { getFeaturedCountryItems } from "@/lib/products";
import { getHomeContent } from "@/lib/site-content";
import type { CountryItemWithProduct } from "@/types/database";
import type { Metadata } from "next";
import { Feather, Heart, Leaf, Rabbit } from "lucide-react";
import Image from "next/image";
import Link from "@/components/ui/IntentPrefetchLink";
import { resolveChristmasGlow } from "@/theme/christmas/config";
import { FirSkyline } from "@/theme/christmas/FirSkyline";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Home",
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const selectedCountryCode = await getSelectedCountryCode();
  // Christmas: "gradient" glow sections with a fir-tree skyline, or "plain" (null when the theme is off).
  const glow = resolveChristmasGlow((await searchParams).glow);
  const glowGradient = glow === "gradient";
  const glowText = glowGradient ? "text-[#A3445F]" : "text-hb-accent";
  const [countries, selectedCountry, featuredItems, homeContent] = await Promise.all([
    getActiveCountries(),
    getCountryByCode(selectedCountryCode),
    getFeaturedCountryItems(selectedCountryCode),
    getHomeContent(),
  ]);
  const country =
    selectedCountry ??
    countries.find((item) => item.code === getDefaultCountryCode()) ??
    countries[0] ??
    null;
  const showcaseImageUrl = homeContent.imageShowcase.image_url;
  const pureIntroImageUrl =
    homeContent.pureIntro.image_url ??
    homeContent.pureIntro.secondary_image_url ??
    homeContent.imageShowcase.image_url;
  const storyImageUrl = homeContent.story.image_url;
  const differenceImageUrl = homeContent.difference.image_url;
  const pureIntroItems = getPureIntroPopupItems(featuredItems);

  return (
    <div className="bg-hb-bg text-hb-accent">
      <HeroBanner hero={homeContent.hero} />

      {homeContent.tintRadiance.is_active ? (
        <section
          className={
            glowGradient ? "hb-glow relative pb-[120px] md:pb-[170px]" : "bg-hb-bg"
          }
        >
          <div
            className={`${shell} grid gap-10 py-[100px] md:grid-cols-2 md:items-center lg:py-[135px]`}
          >
            <h2 className="text-[32px] font-normal leading-[1.3] text-hb-accent lg:text-[40px]">
              {homeContent.tintRadiance.title}
            </h2>
            <div className="max-w-2xl space-y-8">
              {homeContent.tintRadiance.body ? (
                <p className={`text-base font-light leading-7 ${glowText}`}>
                  {homeContent.tintRadiance.body}
                </p>
              ) : null}
              {homeContent.tintRadiance.cta_label &&
              homeContent.tintRadiance.cta_href ? (
                <Link
                  className={`inline-block text-base font-normal uppercase tracking-wide underline ${glowText}`}
                  href="/our-story"
                >
                  {homeContent.tintRadiance.cta_label}
                </Link>
              ) : null}
            </div>
          </div>
          {glowGradient ? <FirSkyline seed={31} /> : null}
        </section>
      ) : null}

      <section id="featured-products" className={`${shell} py-8 lg:py-12`}>
        <ProductGrid
          items={featuredItems}
          selectedCountryName={country?.name ?? selectedCountryCode}
        />
      </section>

      {showcaseImageUrl ? (
      <section
        className={`px-5 pt-[60px] md:px-[30px] md:pt-20 lg:px-[30px] lg:pt-[160px] ${
          glowGradient
            ? "hb-glow relative mb-[30px] pb-[120px] md:pb-[170px] lg:mb-[90px]"
            : "bg-hb-bg pb-[30px] md:pb-20 lg:mb-[200px] lg:pb-[25px]"
        }`}
      >
        <div className="mx-auto max-w-[1029px]">
          <ScrollTranslateY maxPixels={100}>
            <h2 className="text-[23px] font-normal leading-[1.2] text-hb-accent md:text-[33px] md:leading-[1.1] lg:text-[60px] lg:leading-[1.15]">
              {homeContent.imageShowcase.title}
            </h2>
          </ScrollTranslateY>
          <Image
            alt={homeContent.imageShowcase.image_alt ?? ""}
            className="mx-auto mt-10 hidden rotate-[10deg] object-cover md:block lg:mt-[-37px]"
            height={272}
            sizes="218px"
            src={showcaseImageUrl}
            width={218}
          />
        </div>
        {glowGradient ? <FirSkyline seed={32} /> : null}
      </section>
      ) : null}

      <section className="bg-hb-bg px-5 py-12 md:px-8 md:py-20 lg:mb-[220px] lg:px-[30px] lg:py-0">
        <div className="mx-auto grid w-full max-w-[1260px] gap-10 lg:grid-cols-[minmax(0,63fr)_minmax(0,37fr)] lg:gap-0">
          {pureIntroImageUrl ? (
            <div className="relative aspect-[4/5] w-full lg:w-[calc(100%-24px)] lg:-translate-x-7">
              <Image
                alt={homeContent.pureIntro.image_alt ?? ""}
                className="object-cover object-center"
                fill
                sizes="(min-width: 1024px) 794px, 100vw"
                src={pureIntroImageUrl}
              />
            </div>
          ) : null}
          <div className="w-full lg:pt-[150px]">
            <ScrollTranslateY maxPixels={70}>
              <h2 className="text-[40px] font-normal leading-[1.15] text-hb-accent md:text-[44px] lg:whitespace-nowrap">
                {homeContent.pureIntro.title}
              </h2>
            </ScrollTranslateY>
            <h3 className="mt-5 text-[26px] font-normal leading-[1.3] text-hb-accent md:mt-10 md:text-[28px]">
              {homeContent.pureIntro.subtitle}
            </h3>
            <p className="mt-6 text-[16px] font-light leading-[1.6] text-hb-accent md:mt-[52px]">
              {homeContent.pureIntro.body}
            </p>
            {homeContent.pureIntro.cta_label ? (
              <FeaturedProductsDialog
                items={pureIntroItems}
                label={homeContent.pureIntro.cta_label}
              />
            ) : null}
          </div>
        </div>
      </section>

      <section
        className="home-story-section"
        id="our-story"
      >
        {storyImageUrl ? (
          <div className="home-story-media">
            <div className="home-story-image">
              <Image
                alt={homeContent.story.image_alt ?? "Heaven Beauty model"}
                className="object-cover object-center"
                fill
                sizes="(min-width: 768px) 50vw, 100vw"
                src={storyImageUrl}
              />
            </div>
          </div>
        ) : null}
        <div className="home-story-content">
          <div className="home-story-inner">
            <h3 className="home-story-title">
              {homeContent.story.title}
            </h3>
            <p className="home-story-body">
              {homeContent.story.body}
            </p>
            {homeContent.story.cta_label && homeContent.story.cta_href ? (
              <div className="home-story-cta-row">
                <Link
                  className="home-story-cta"
                  href="/our-story"
                >
                  {homeContent.story.cta_label}
                </Link>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <section className="home-difference-section">
        {differenceImageUrl ? (
          <div className="home-difference-media">
            <div className="home-difference-image">
              <Image
                alt={
                  homeContent.difference.image_alt ??
                  "Heaven Beauty model holding a tint"
                }
                className="object-cover object-center"
                fill
                sizes="(min-width: 768px) 50vw, 100vw"
                src={differenceImageUrl}
              />
            </div>
          </div>
        ) : null}
        <div className="home-difference-content">
          <div className="home-difference-inner">
            <h3 className="home-difference-title">
              {homeContent.difference.title}
            </h3>
            <p className="home-difference-body">
              {homeContent.difference.body}
            </p>
          </div>
        </div>
      </section>

      <section className="bg-hb-bg px-5 py-14 md:px-8 md:py-20" aria-label="Heaven Beauty product values">
        <div className="mx-auto grid max-w-5xl grid-cols-2 gap-x-6 gap-y-12 md:grid-cols-4">
          {[
            { label: "Cruelty Free", Icon: Rabbit },
            { label: "Lightweight Feel", Icon: Feather },
            { label: "Vegan and Conscious", Icon: Leaf },
            { label: "Self-Love Infused", Icon: Heart },
          ].map(({ label, Icon }) => (
            <div className="flex flex-col items-center gap-5 text-center" key={label}>
              <Icon aria-hidden="true" className="h-11 w-11 stroke-[1.25]" />
              <p className="text-sm font-normal uppercase tracking-[0.04em] md:text-base">{label}</p>
            </div>
          ))}
        </div>
      </section>

    </div>
  );
}

function getPureIntroPopupItems(
  featuredItems: CountryItemWithProduct[],
) {
  return featuredItems.filter(
    (item) => item.show_in_home_shop_popup,
  );
}
