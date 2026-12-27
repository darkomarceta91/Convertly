import { useEffect } from 'react';
import { ResolvedLocation } from '../data/seoRoutes';

function upsertMeta(selector: string, attrName: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLink(rel: string, href: string) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function upsertJsonLd(data: Record<string, unknown> | Record<string, unknown>[]) {
  let script = document.getElementById('convertly-jsonld') as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = 'convertly-jsonld';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(data);
}

export function useSeoMeta(location: ResolvedLocation) {
  useEffect(() => {
    const origin =
      typeof window !== 'undefined' && window.location.origin
        ? window.location.origin
        : 'https://ais-pre-aoxqadqell7fo4ykn5r6hn-477701367038.europe-west2.run.app';
    const canonicalUrl = `${origin}${location.canonicalPath}`;
    const ogImageUrl = `${origin}/og-image.jpg`;

    document.title = location.title;

    upsertMeta('meta[name="description"]', 'name', 'description', location.description);
    upsertMeta(
      'meta[name="robots"]',
      'name',
      'robots',
      location.indexable ? 'index, follow' : 'noindex, follow'
    );

    if (location.kind !== 'not-found') {
      upsertLink('canonical', canonicalUrl);
    }

    upsertMeta('meta[property="og:title"]', 'property', 'og:title', location.title);
    upsertMeta('meta[property="og:description"]', 'property', 'og:description', location.description);
    upsertMeta('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
    upsertMeta('meta[property="og:image"]', 'property', 'og:image', ogImageUrl);
    upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', location.title);
    upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', location.description);
    upsertMeta('meta[name="twitter:image"]', 'name', 'twitter:image', ogImageUrl);

    const schemas: Record<string, unknown>[] = [
      {
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name: location.conversionPage ? `${location.conversionPage.h1} — CONVERTLY` : 'CONVERTLY',
        url: canonicalUrl,
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'All',
        browserRequirements: 'Requires a modern browser with HTML5 Canvas and JavaScript enabled.',
        description: location.description,
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
        },
      },
    ];

    if (location.conversionPage) {
      schemas.push({
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Home',
            item: `${origin}/`,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name:
              location.conversionPage.category === 'images'
                ? 'Image Converter'
                : location.conversionPage.category === 'pdf'
                ? 'PDF Tools'
                : 'Archive Tools',
            item: `${origin}/${location.conversionPage.category}`,
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: location.conversionPage.label,
            item: canonicalUrl,
          },
        ],
      });

      if (location.conversionPage.faq.length > 0) {
        schemas.push({
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: location.conversionPage.faq.map((item) => ({
            '@type': 'Question',
            name: item.question,
            acceptedAnswer: {
              '@type': 'Answer',
              text: item.answer,
            },
          })),
        });
      }
    }

    upsertJsonLd(schemas);
  }, [location]);
}
