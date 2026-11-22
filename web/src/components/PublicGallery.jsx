import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Expand, Play, X } from 'lucide-react';
import { GALLERY_CATEGORIES, categoryLabel } from '../lib/gallery';

const PAGE = 9;

function Lightbox({ photos, index, onClose, onIndex }) {
  const closeRef = useRef(null);
  const touch = useRef(null);
  const photo = photos[index];
  const prev = useCallback(() => onIndex((index - 1 + photos.length) % photos.length), [index, photos.length, onIndex]);
  const next = useCallback(() => onIndex((index + 1) % photos.length), [index, photos.length, onIndex]);

  useEffect(() => {
    const onKey = e => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'ArrowRight') next();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prevOverflow; };
  }, [onClose, prev, next]);

  // Preload neighbours so next/previous feels instant.
  useEffect(() => {
    [photos[(index + 1) % photos.length], photos[(index - 1 + photos.length) % photos.length]].forEach(p => { if (p && p.media_type !== 'video') new Image().src = p.image_url; });
  }, [index, photos]);

  return <div className="gal-lb" role="dialog" aria-modal="true" aria-label="Photo viewer" onClick={onClose}
    onTouchStart={e => { touch.current = e.touches[0].clientX; }}
    onTouchEnd={e => { if (touch.current === null) return; const dx = e.changedTouches[0].clientX - touch.current; touch.current = null; if (Math.abs(dx) > 50) (dx > 0 ? prev : next)(); }}>
    <button ref={closeRef} type="button" className="gal-lb-close" aria-label="Close photo viewer" onClick={onClose}><X size={24}/></button>
    <span className="gal-lb-count" aria-live="polite">{index + 1} / {photos.length}</span>
    {photos.length > 1 && <button type="button" className="gal-lb-nav gal-lb-prev" aria-label="Previous photo" onClick={e => { e.stopPropagation(); prev(); }}><ChevronLeft size={28}/></button>}
    <figure className="gal-lb-fig" onClick={e => e.stopPropagation()}>
      {photo.media_type === 'video'
        ? (photo.video_source === 'youtube'
          ? <div className="gal-lb-video"><iframe key={photo.id} src={`https://www.youtube-nocookie.com/embed/${photo.video_url}?autoplay=1&rel=0`} title={photo.title || 'Academy video'} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen/></div>
          : <video key={photo.id} className="gal-lb-player" src={photo.video_url} poster={photo.image_url} controls autoPlay playsInline preload="metadata"/>)
        : <img key={photo.id} src={photo.image_url} alt={photo.title || `${categoryLabel(photo.category)} at AADI Rifle Shooting Academy`}/>}
      <figcaption>
        <span className="gal-lb-cat">{categoryLabel(photo.category)}</span>
        {photo.title && <b>{photo.title}</b>}
      </figcaption>
    </figure>
    {photos.length > 1 && <button type="button" className="gal-lb-nav gal-lb-next" aria-label="Next photo" onClick={e => { e.stopPropagation(); next(); }}><ChevronRight size={28}/></button>}
    <Link to="/signup" className="gal-lb-cta" onClick={e => e.stopPropagation()}>Join the academy <ArrowRight size={16}/></Link>
  </div>;
}

export default function PublicGallery({ photos }) {
  const [cat, setCat] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState(-1);

  const cats = useMemo(() => GALLERY_CATEGORIES.filter(([k]) => photos.some(p => p.category === k)), [photos]);
  const videoCount = useMemo(() => photos.filter(p => p.media_type === 'video').length, [photos]);
  const filtered = useMemo(() => cat === 'all' ? photos : cat === 'video' ? photos.filter(p => p.media_type === 'video') : photos.filter(p => p.category === cat), [photos, cat]);
  const visible = filtered.slice(0, shown);
  const pick = k => { setCat(k); setShown(PAGE); };
  const close = useCallback(() => setOpen(-1), []);

  if (!photos.length) return null;
  return <section className="gal-section" id="gallery">
    <div className="sec-head"><span className="sec-pill">Life at AADI</span><h2>See the academy in action</h2><p>Our range, our shooters and our proudest moments. Every photo is from the academy.</p></div>

    {(cats.length > 1 || videoCount > 0) && <div className="gal-filters" role="tablist" aria-label="Filter photos">
      <button type="button" role="tab" aria-selected={cat === 'all'} className={cat === 'all' ? 'active' : ''} onClick={() => pick('all')}>All <small>{photos.length}</small></button>
      {cats.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={cat === k} className={cat === k ? 'active' : ''} onClick={() => pick(k)}>{label} <small>{photos.filter(p => p.category === k).length}</small></button>)}
      {videoCount > 0 && <button type="button" role="tab" aria-selected={cat === 'video'} className={cat === 'video' ? 'active' : ''} onClick={() => pick('video')}><Play size={14}/> Videos <small>{videoCount}</small></button>}
    </div>}

    <div className="gal-grid">
      {visible.map((p, i) => {
        const big = i === 0 && cat === 'all' && p.is_featured && visible.length > 3;
        return <button key={p.id} type="button" className={`gal-tile ${big ? 'big' : ''}`} onClick={() => setOpen(i)} aria-label={`${p.media_type === 'video' ? 'Play video' : 'Open photo'}${p.title ? `: ${p.title}` : ''}`}>
        <img src={p.image_url} alt={p.title || `${categoryLabel(p.category)} at AADI Rifle Shooting Academy`} className={p.video_source === 'youtube' ? 'yt' : ''} loading="lazy" decoding="async"/>
        <span className="gal-tile-shade"/>
        {p.media_type === 'video' && <span className="gal-tile-play" aria-hidden="true"><Play size={26} fill="currentColor"/></span>}
        <span className="gal-tile-cap"><em>{p.media_type === 'video' ? 'Video' : categoryLabel(p.category)}</em>{p.title && <b>{p.title}</b>}</span>
        <span className="gal-tile-zoom" aria-hidden="true"><Expand size={16}/></span>
      </button>; })}
    </div>

    <div className="gal-foot">
      {shown < filtered.length && <button type="button" className="gal-more" onClick={() => setShown(shown + PAGE)}>Show more photos ({filtered.length - shown} more)</button>}
      <div className="gal-cta"><span>Ready to be part of it?</span><Link to="/signup" className="nav-register">Join the academy <ArrowRight size={16}/></Link></div>
    </div>

    {open >= 0 && visible[open] && <Lightbox photos={visible} index={open} onClose={close} onIndex={setOpen}/>}
  </section>;
}
