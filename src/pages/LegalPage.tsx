import { useQuery } from '@tanstack/react-query';
import type { LegalBlock, LegalPageId, LegalPagePayload } from '@shared/legal/document';
import { API_ROUTES } from '@shared/api';
import { CRUMB_NAMES, PAGE_DESCRIPTIONS, PAGE_NAMES } from '@shared/page-meta';
import { paths } from '@shared/site-paths';
import { PageHero } from '@/components/PageHero';
import { usePageTitle } from '@/context/PublicSiteContext';
import { useFeatures, useHeroSlides } from '@/hooks/useSiteContent';
import { ApiRequestError, getJson } from '@/lib/api/http';
import { describeError } from '@/lib/errors';
import { queryKeys } from '@/lib/queryClient';
import { NotFoundPage } from './NotFoundPage';
import '@/styles/legal.css';

/** "2026-12-27" as "27 December 2026", whatever the browser's timezone. */
const longDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function Block({ block }: { block: LegalBlock }) {
  if (typeof block === 'string') return <p>{block}</p>;
  if ('list' in block) {
    return (
      <ul>
        {block.list.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    );
  }
  return (
    <p className="te-legal-confirm" data-legal-confirm>
      <strong>[CLIENT TO CONFIRM]</strong> {block.confirm}
    </p>
  );
}

/**
 * `/privacy` and `/terms`: the text in `shared/legal/`, from `GET /api/legal/:page`. The
 * server decides whether the page exists: an unfinished text is a 404 in production, and
 * elsewhere a draft with a notice (`server/src/legal.ts`).
 */
export function LegalPage({ page }: { page: LegalPageId }) {
  const published = useFeatures().legal[page];
  const { data, error } = useQuery({
    queryKey: queryKeys.legal(page),
    queryFn: () => getJson<LegalPagePayload>(`${API_ROUTES.legal}/${page}`),
    retry: (failures, e) => !(e instanceof ApiRequestError && e.status === 404) && failures < 1
  });
  if (error instanceof ApiRequestError && error.status === 404) return <NotFoundPage />;
  // Not known to be published yet: nothing until the server says whether there's a draft.
  if (!published && !data && !error) return null;
  return <LegalText page={page} data={data} problem={error ? describeError(error) : null} />;
}

function LegalText({ page, data, problem }: { page: LegalPageId; data: LegalPagePayload | undefined; problem: string | null }) {
  usePageTitle(page);
  const slides = useHeroSlides();
  return (
    <>
      <PageHero
        compact
        image={slides[0]?.url}
        crumbs={[{ label: CRUMB_NAMES.home, to: paths.home }, { label: CRUMB_NAMES[page] }]}
        title={PAGE_NAMES[page]}
        subtitle={PAGE_DESCRIPTIONS[page]}
      />
      <section className="te-ed-section" data-legal={page}>
        <div className="te-container">
          <div className="te-legal">
            {problem && <p role="alert">{problem}</p>}
            {data && (
              <>
                {data.draft && (
                  <p role="note" className="te-legal-draft" data-legal-draft>
                    <strong>Draft.</strong> This page isn’t published: it still has questions for the client. The live site answers 404 here until they’re all answered.
                  </p>
                )}
                <p className="te-ed-meta">Last updated {longDate(data.updated)}</p>
                <p>{data.intro}</p>
                {data.sections.map((section) => (
                  <section key={section.id} id={section.id} aria-labelledby={`${section.id}-heading`}>
                    <h2 id={`${section.id}-heading`}>{section.heading}</h2>
                    {section.blocks.map((block, i) => (
                      <Block key={i} block={block} />
                    ))}
                  </section>
                ))}
              </>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
