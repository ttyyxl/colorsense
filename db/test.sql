SELECT
    tablename,
    rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'cs_users',
    'cs_diagnoses',
    'cs_outfit_records',
    'cs_community_posts',
    'cs_post_likes',
    'cs_post_comments'
  )
ORDER BY tablename;