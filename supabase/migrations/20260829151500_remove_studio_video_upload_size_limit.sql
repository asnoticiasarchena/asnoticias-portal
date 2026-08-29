update storage.buckets
set file_size_limit = null
where id in ('post-videos', 'studio-attachments-raw');
