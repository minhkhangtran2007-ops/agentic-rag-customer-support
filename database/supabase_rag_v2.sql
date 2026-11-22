CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE public.sop_vectors
    ADD COLUMN IF NOT EXISTS sop_code text,
    ADD COLUMN IF NOT EXISTS category text,
    ADD COLUMN IF NOT EXISTS title text;

UPDATE public.sop_vectors
SET
    sop_code = COALESCE(
        NULLIF(sop_code, ''),
        NULLIF(metadata ->> 'policy_id', ''),
        'LEGACY_' || SUBSTRING(MD5(COALESCE(content, '')), 1, 16)
    ),
    category = COALESCE(
        NULLIF(category, ''),
        NULLIF(metadata ->> 'category', ''),
        'legacy'
    ),
    title = COALESCE(
        NULLIF(title, ''),
        NULLIF(metadata ->> 'title', ''),
        'Tài liệu SOP cũ'
    )
WHERE NULLIF(sop_code, '') IS NULL
   OR NULLIF(category, '') IS NULL
   OR NULLIF(title, '') IS NULL;

ALTER TABLE public.sop_vectors
    ALTER COLUMN sop_code SET NOT NULL;

WITH duplicate_rows AS (
    SELECT
        ctid,
        ROW_NUMBER() OVER (
            PARTITION BY sop_code
            ORDER BY ctid
        ) AS duplicate_number
    FROM public.sop_vectors
)
UPDATE public.sop_vectors AS d
SET sop_code = d.sop_code || '_LEGACY_' || duplicates.duplicate_number::text
FROM duplicate_rows AS duplicates
WHERE d.ctid = duplicates.ctid
  AND duplicates.duplicate_number > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_sop_vectors_sop_code
    ON public.sop_vectors (sop_code);

ALTER TABLE public.sop_vectors
    ADD COLUMN IF NOT EXISTS fts tsvector
    GENERATED ALWAYS AS (
        to_tsvector(
            'simple',
            COALESCE(title, '') || ' ' || COALESCE(content, '')
        )
    ) STORED;

CREATE INDEX IF NOT EXISTS idx_sop_vectors_fts
    ON public.sop_vectors USING GIN (fts);

CREATE INDEX IF NOT EXISTS idx_sop_vectors_category
    ON public.sop_vectors USING BTREE (category);

DROP FUNCTION IF EXISTS public.match_sop_hybrid(
    text,
    vector,
    text,
    integer
);

CREATE OR REPLACE FUNCTION public.match_sop_hybrid(
    query_text text,
    query_embedding vector(768),
    filter_categories text[] DEFAULT NULL,
    match_count int DEFAULT 4
)
RETURNS TABLE (
    sop_code text,
    title text,
    content text,
    category text,
    rrf_score double precision
)
LANGUAGE sql
STABLE
AS $function$
    WITH filtered_documents AS NOT MATERIALIZED (
        SELECT
            d.sop_code,
            d.title,
            d.content,
            d.category,
            d.embedding,
            d.fts
        FROM public.sop_vectors AS d
        WHERE filter_categories IS NULL
           OR CARDINALITY(filter_categories) = 0
           OR d.category = ANY(filter_categories)
    ),
    parsed_query AS (
        SELECT websearch_to_tsquery('simple', COALESCE(query_text, '')) AS tsquery
    ),
    text_candidates AS (
        SELECT
            d.sop_code,
            ts_rank_cd(d.fts, q.tsquery) AS search_rank
        FROM filtered_documents AS d
        CROSS JOIN parsed_query AS q
        WHERE numnode(q.tsquery) > 0
          AND d.fts @@ q.tsquery
        ORDER BY search_rank DESC, d.sop_code
        LIMIT GREATEST(COALESCE(match_count, 4) * 5, 20)
    ),
    text_ranked AS (
        SELECT
            c.sop_code,
            ROW_NUMBER() OVER (
                ORDER BY c.search_rank DESC, c.sop_code
            ) AS position
        FROM text_candidates AS c
    ),
    vector_candidates AS (
        SELECT
            d.sop_code,
            d.embedding <=> query_embedding AS distance
        FROM filtered_documents AS d
        WHERE d.embedding IS NOT NULL
        ORDER BY distance, d.sop_code
        LIMIT GREATEST(COALESCE(match_count, 4) * 5, 20)
    ),
    vector_ranked AS (
        SELECT
            c.sop_code,
            ROW_NUMBER() OVER (
                ORDER BY c.distance, c.sop_code
            ) AS position
        FROM vector_candidates AS c
    ),
    reciprocal_ranks AS (
        SELECT t.sop_code, 1.0 / (60.0 + t.position) AS score
        FROM text_ranked AS t
        UNION ALL
        SELECT v.sop_code, 1.0 / (60.0 + v.position) AS score
        FROM vector_ranked AS v
    ),
    fused_scores AS (
        SELECT r.sop_code, SUM(r.score)::double precision AS score
        FROM reciprocal_ranks AS r
        GROUP BY r.sop_code
    )
    SELECT
        d.sop_code,
        d.title,
        d.content,
        d.category,
        f.score AS rrf_score
    FROM fused_scores AS f
    JOIN public.sop_vectors AS d ON d.sop_code = f.sop_code
    ORDER BY f.score DESC, d.sop_code
    LIMIT GREATEST(COALESCE(match_count, 4), 1);
$function$;
