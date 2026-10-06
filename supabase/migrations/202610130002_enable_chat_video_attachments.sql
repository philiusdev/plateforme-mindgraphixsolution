-- Aligne les buckets privés existants sur l'interface qui permet aux
-- administrateurs d'envoyer des vidéos MP4/MOV de moins de 10 Mo.
update storage.buckets
set allowed_mime_types = array[
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'video/mp4',
  'video/quicktime'
]::text[]
where id in ('chat-attachments', 'faso-chat-attachments');
