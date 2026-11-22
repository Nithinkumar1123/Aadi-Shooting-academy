import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, ImagePlus, Info, Link2, Pin, PinOff, Play, Trash2, UploadCloud, Video } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { GALLERY_BUCKET, GALLERY_CATEGORIES, MAX_VIDEO_MB, isVideoFile, prepareImage, videoPoster, youtubeId } from '../lib/gallery';

const sortPhotos = (a, b) => (b.is_featured - a.is_featured) || (a.sort_order - b.sort_order) || (new Date(b.created_at) - new Date(a.created_at));

export default function Gallery() {
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('all');
  const [category, setCategory] = useState('training');
  const [queue, setQueue] = useState([]);
  const [over, setOver] = useState(false);
  const [enhance, setEnhance] = useState(true);
  const [ytUrl, setYtUrl] = useState('');
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('gallery_photos').select('*');
    if (e) {
      setError(/gallery_photos/.test(e.message) ? 'The gallery is not set up yet. Run migration 028_gallery.sql in the Supabase SQL Editor, then refresh this page.' : e.message);
    } else { setError(''); setPhotos((data || []).sort(sortPhotos)); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function uploadFiles(fileList) {
    const files = [...fileList]; if (!files.length) return;
    setNotice(''); setError('');
    const items = files.map((f, i) => ({ key: `${Date.now()}-${i}`, name: f.name, status: 'wait', msg: 'Waiting' }));
    setQueue(items);
    const patch = (key, status, msg) => setQueue(q => q.map(x => x.key === key ? { ...x, status, msg } : x));
    const { data: { user } } = await supabase.auth.getUser();
    const minOrder = photos.reduce((m, p) => Math.min(m, p.sort_order), 0);
    let ok = 0;
    for (let i = 0; i < files.length; i++) {
      const key = items[i].key;
      try {
        const f = files[i], video = isVideoFile(f);
        patch(key, 'work', video ? 'Preparing video…' : 'Enhancing photo…');
        const { blob, width, height } = video ? await videoPoster(f) : await prepareImage(f, { enhance });
        patch(key, 'work', 'Uploading…');
        const id = crypto.randomUUID();
        const ext = video ? (f.type === 'video/webm' ? 'webm' : /\.mov$/i.test(f.name) ? 'mov' : 'mp4') : 'jpg';
        const path = video ? `${id}.${ext}` : `${id}.jpg`, posterPath = video ? `${id}-poster.jpg` : null;
        const storageErr = e => new Error(/row-level security|not found/i.test(e.message) ? 'Storage is not set up. Run migrations 028 and 029 in Supabase.' : /size|exceed|too large/i.test(e.message) ? `File is too large for storage (limit ${MAX_VIDEO_MB} MB).` : e.message);
        if (video) {
          const { error: ve } = await supabase.storage.from(GALLERY_BUCKET).upload(path, f, { contentType: f.type || 'video/mp4', cacheControl: '31536000' });
          if (ve) throw storageErr(ve);
        }
        const imgPath = video ? posterPath : path;
        const { error: upErr } = await supabase.storage.from(GALLERY_BUCKET).upload(imgPath, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
        if (upErr) { if (video) await supabase.storage.from(GALLERY_BUCKET).remove([path]); throw storageErr(upErr); }
        const pub = p => supabase.storage.from(GALLERY_BUCKET).getPublicUrl(p).data.publicUrl;
        const { error: dbErr } = await supabase.from('gallery_photos').insert({
          storage_path: path, image_url: pub(imgPath), category, width, height, title: null,
          media_type: video ? 'video' : 'photo', video_source: video ? 'file' : null, video_url: video ? pub(path) : null, poster_path: posterPath,
          sort_order: minOrder - (files.length - i), created_by: user?.id || null,
        });
        if (dbErr) { await supabase.storage.from(GALLERY_BUCKET).remove([path, imgPath]); throw dbErr; }
        patch(key, 'done', 'Added'); ok++;
      } catch (err) { patch(key, 'fail', err.message || 'Failed'); }
    }
    await load();
    if (ok) setNotice(`${ok} item${ok > 1 ? 's' : ''} added and live on the website. Add a caption to each so visitors know what they are looking at.`);
    setTimeout(() => setQueue(q => q.every(x => x.status === 'done') ? [] : q), 4000);
  }

  async function addYoutube(e) {
    e.preventDefault(); setError(''); setNotice('');
    const vid = youtubeId(ytUrl);
    if (!vid) { setError('That does not look like a YouTube link. Paste the video address, for example https://youtu.be/abc123XYZ_0'); return; }
    const { data: { user } } = await supabase.auth.getUser();
    const minOrder = photos.reduce((m, p) => Math.min(m, p.sort_order), 0);
    const { error: de } = await supabase.from('gallery_photos').insert({
      storage_path: null, image_url: `https://img.youtube.com/vi/${vid}/hqdefault.jpg`, video_url: vid, video_source: 'youtube', media_type: 'video',
      category, width: 1280, height: 720, sort_order: minOrder - 1, created_by: user?.id || null,
    });
    if (de) { setError(/media_type|video_/.test(de.message) ? 'Videos are not set up yet. Run migration 029_gallery_videos.sql in Supabase.' : de.message); return; }
    setYtUrl(''); setNotice('YouTube video added and live on the website.'); load();
  }

  async function update(p, fields) {
    setPhotos(list => list.map(x => x.id === p.id ? { ...x, ...fields } : x).sort(sortPhotos));
    const { error: e } = await supabase.from('gallery_photos').update(fields).eq('id', p.id);
    if (e) { setError(e.message); load(); }
  }

  async function remove(p) {
    if (!window.confirm('Delete this permanently? It will disappear from the website.')) return;
    const { error: e } = await supabase.from('gallery_photos').delete().eq('id', p.id);
    if (e) { setError(e.message); return; }
    const paths = [p.storage_path, p.poster_path].filter(Boolean);
    if (paths.length) await supabase.storage.from(GALLERY_BUCKET).remove(paths);
    setPhotos(list => list.filter(x => x.id !== p.id));
    setNotice('Photo deleted.');
  }

  // Move within the group of equal "pinned" status, then renumber so ordering is always unambiguous.
  async function move(p, dir) {
    const ordered = [...photos].sort(sortPhotos);
    const group = ordered.filter(x => x.is_featured === p.is_featured);
    const gi = group.findIndex(x => x.id === p.id), ti = gi + dir;
    if (ti < 0 || ti >= group.length) return;
    [group[gi], group[ti]] = [group[ti], group[gi]];
    const others = ordered.filter(x => x.is_featured !== p.is_featured);
    const next = [...(p.is_featured ? group : others), ...(p.is_featured ? others : group)].map((x, i) => ({ ...x, sort_order: i }));
    setPhotos(next.sort(sortPhotos));
    const changed = next.filter(x => photos.find(o => o.id === x.id)?.sort_order !== x.sort_order);
    const res = await Promise.all(changed.map(x => supabase.from('gallery_photos').update({ sort_order: x.sort_order }).eq('id', x.id)));
    if (res.some(r => r.error)) { setError('Could not save the new order.'); load(); }
  }

  const shown = photos.filter(p => filter === 'all' || (filter === 'live' ? p.is_published : !p.is_published));
  const live = photos.filter(p => p.is_published).length;

  return <>
    <div className="page-heading">
      <div><p className="eyebrow">Website</p><h1>Photo gallery</h1><p className="muted">Photos you publish appear on the public home page for everyone, so new visitors can see the academy before they join.</p></div>
    </div>

    {error && <div className="alert error" role="alert">{error}</div>}
    {notice && <div className="alert success" role="status">{notice}</div>}

    <section className="panel">
      <div className="panel-heading"><div><h2>Add photos & videos</h2><p className="muted">Select several at once. Photos are auto-enhanced and resized; everything goes live immediately.</p></div></div>
      <div className={`ag-drop ${over ? 'over' : ''}`}
        onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); uploadFiles(e.dataTransfer.files); }}>
        <UploadCloud size={34}/>
        <b>Drag photos or videos here, or choose from your device</b>
        <p>Photos: JPG, PNG or WEBP up to 20 MB. Videos: MP4, WEBM or MOV up to {MAX_VIDEO_MB} MB. On a phone, pick straight from your camera roll.</p>
        <div className="ag-drop-row">
          <label>Category <select value={category} onChange={e => setCategory(e.target.value)}>{GALLERY_CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="ag-check"><input type="checkbox" checked={enhance} onChange={e => setEnhance(e.target.checked)}/> Auto-enhance photos</label>
          <button type="button" className="primary" onClick={() => fileRef.current?.click()}><ImagePlus size={17}/> Choose files</button>
        </div>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" multiple hidden onChange={e => { uploadFiles(e.target.files); e.target.value = ''; }}/>
      </div>
      <form className="ag-yt" onSubmit={addYoutube}>
        <Link2 size={18}/>
        <input type="url" value={ytUrl} onChange={e => setYtUrl(e.target.value)} placeholder="Or paste a YouTube link (best for long videos)" aria-label="YouTube link"/>
        <button type="submit" className="ag-btn" disabled={!ytUrl.trim()}><Video size={14}/> Add video link</button>
      </form>
      {queue.length > 0 && <div className="ag-queue" aria-live="polite">{queue.map(q => <div key={q.key} className={`ag-q ${q.status}`}><span>{q.name}</span><em>{q.msg}</em></div>)}</div>}
    </section>

    <section className="panel">
      <div className="ag-toolbar">
        <div className="panel-heading" style={{ margin: 0 }}><div><h2>Your gallery</h2><p className="muted">{photos.length} total · {live} live on the website</p></div></div>
        <div className="ag-tabs" role="tablist" aria-label="Filter photos">
          {[['all', 'All'], ['live', 'Live'], ['hidden', 'Hidden']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={filter === k} className={filter === k ? 'active' : ''} onClick={() => setFilter(k)}>{l}</button>)}
        </div>
      </div>
      <p className="ag-hint"><Info size={16}/><span><b>Tip:</b> Use <b>Pin</b> to show a photo first on the website. Use the arrows to change the order. <b>Hide</b> keeps a photo here but removes it from the website.</span></p>

      {loading ? <p className="muted">Loading photos…</p> : shown.length === 0
        ? <div className="ag-empty"><ImagePlus size={32}/><b>{photos.length ? 'No photos in this view' : 'No photos yet'}</b>{photos.length ? 'Try another filter.' : 'Add your first photos above. Training, the range and match days work best.'}</div>
        : <div className="ag-grid">{shown.map(p => {
          const idx = photos.findIndex(x => x.id === p.id);
          return <article key={p.id} className={`ag-card ${p.is_published ? '' : 'hidden-photo'}`}>
            <div className="ag-img"><img src={p.image_url} alt={p.title || 'Academy photo'} loading="lazy" className={p.video_source === 'youtube' ? 'yt' : ''}/>{p.media_type === 'video' && <span className="ag-play"><Play size={20}/></span>}
              <div className="ag-badges">{p.media_type === 'video' && <span className="ag-badge">Video</span>}{p.is_featured && <span className="ag-badge gold">Pinned</span>}{!p.is_published && <span className="ag-badge dark">Hidden</span>}</div></div>
            <div className="ag-body">
              <input type="text" defaultValue={p.title || ''} maxLength={90} placeholder="Add a caption (optional)" aria-label="Photo caption" onBlur={e => { const v = e.target.value.trim(); if (v !== (p.title || '')) update(p, { title: v || null }); }}/>
              <select value={p.category} aria-label="Category" onChange={e => update(p, { category: e.target.value })}>{GALLERY_CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </div>
            <div className="ag-actions">
              <button type="button" className="ag-btn" onClick={() => move(p, -1)} disabled={filter !== 'all' || idx === 0} aria-label="Move earlier"><ArrowLeft size={14}/></button>
              <button type="button" className="ag-btn" onClick={() => move(p, 1)} disabled={filter !== 'all' || idx === photos.length - 1} aria-label="Move later"><ArrowRight size={14}/></button>
              <button type="button" className="ag-btn" onClick={() => update(p, { is_featured: !p.is_featured })}>{p.is_featured ? <><PinOff size={14}/> Unpin</> : <><Pin size={14}/> Pin</>}</button>
              <button type="button" className="ag-btn" onClick={() => update(p, { is_published: !p.is_published })}>{p.is_published ? <><EyeOff size={14}/> Hide</> : <><Eye size={14}/> Publish</>}</button>
              <button type="button" className="ag-btn danger" onClick={() => remove(p)} aria-label="Delete photo"><Trash2 size={14}/></button>
            </div>
          </article>;
        })}</div>}
    </section>
  </>;
}
