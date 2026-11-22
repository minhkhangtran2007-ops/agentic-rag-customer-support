create or replace function public.get_analysis_analytics()
returns jsonb
language sql
stable
set search_path = public
as $$
    select jsonb_build_object(
        'total_cases',
        (select count(*) from public.analysis_logs),
        'avg_latency_ms',
        coalesce(
            (select avg(execution_time_ms)::double precision
             from public.analysis_logs),
            0.0
        ),
        'like_count',
        (select count(*)
         from public.analysis_feedback
         where rating = 'like'),
        'dislike_count',
        (select count(*)
         from public.analysis_feedback
         where rating = 'dislike'),
        'recent_logs',
        coalesce(
            (
                select jsonb_agg(
                    jsonb_build_object(
                        'id', recent.id,
                        'log_id', recent.log_id,
                        'created_at', recent.created_at,
                        'customer_query', recent.raw_review,
                        'intent', recent.category,
                        'execution_time_ms', recent.execution_time_ms
                    )
                    order by recent.created_at desc, recent.id desc
                )
                from (
                    select
                        id,
                        log_id,
                        created_at,
                        raw_review,
                        category,
                        execution_time_ms
                    from public.analysis_logs
                    order by created_at desc, id desc
                    limit 10
                ) as recent
            ),
            '[]'::jsonb
        )
    );
$$;
