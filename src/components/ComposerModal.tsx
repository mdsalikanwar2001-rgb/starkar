import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  CopyPlus,
  Film,
  Grid2x2,
  Hash,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  LayoutGrid,
  Link2,
  ListFilter,
  MapPin,
  MessageSquareText,
  Music2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Square,
  Tag,
  TrendingUp,
  Trash2,
  Type,
  Users,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { ASSETS } from '../lib/assets';
import {
  STARKAR_AUDIO_CATALOG,
  isValidRemoteAudioUrl,
  playTrackPreview,
  resolveCatalogTrack,
  stopAudioPreview,
  type AudioTrackItem,
} from '../lib/audioCatalog';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import {
  uploadBlobPhotoToCloudinary,
  uploadPhotoToCloudinary,
} from '../lib/cloudinary';
import { uploadReelVideoToR2 } from '../lib/r2';
import { extractHashtags, extractVideoThumbnail, isVideoMedia } from '../lib/media';
import { invalidateAudioTracksCache } from './ReelMediaPlayer';
import type { CustomAudioTrack, NavRoute, Reel } from '../lib/types';

type CreatorMode = 'post' | 'story' | 'reel' | 'live';
type CreatorStep = 'gallery' | 'camera' | 'details';

interface ComposerModalProps {
  initialMode?: 'post' | 'story' | 'reel';
  onClose: () => void;
  onCreated?: () => void;
  onNavigate?: (route: NavRoute) => void;
}

const STUDIO_FRAMES = [
  { id: 's-arch', label: 'Gallery', url: ASSETS.editorialArch },
  { id: 's-fashion', label: 'Couture', url: ASSETS.editorialFashion },
  { id: 's-night', label: 'Nocturne', url: ASSETS.reelNightlife },
  { id: 's-hero', label: 'Horizon', url: ASSETS.welcomeHero },
  { id: 's-gold', label: 'Emblem', url: ASSETS.goldEmblem },
  { id: 's-avatar', label: 'Portrait', url: ASSETS.avatarCreator },
];

const QUICK_LOCATIONS = [
  'India',
  'All India',
  'Bihar',
  'Araria, Bihar',
  'Mumbai',
  'New Delhi',
];

const FILTER_PRESETS = [
  { id: 'none', label: 'Normal', css: '', swatch: 'from-neutral-500 to-neutral-700' },
  { id: 'gold', label: 'Gold', css: 'sepia-[0.28] contrast-[1.08] saturate-[1.15]', swatch: 'from-[#E7C97A] to-[#8C6D24]' },
  { id: 'mono', label: 'Noir', css: 'grayscale contrast-[1.2]', swatch: 'from-neutral-200 to-neutral-900' },
  { id: 'vivid', label: 'Vivid', css: 'saturate-[1.35] contrast-[1.06]', swatch: 'from-fuchsia-500 to-amber-400' },
];

const PROMPT_STARTERS = [
  'Behind the scenes of creating this frame…',
  'One lesson I wish I knew sooner:',
  'Rate this moment from 1 to 10 in the comments.',
  'Day in the life — golden hour edition.',
];

export function ComposerModal({
  initialMode = 'post',
  onClose,
  onCreated,
  onNavigate,
}: ComposerModalProps) {
  const { profile, privateData, language, updatePrivatePrefs } = useAuth();
  const [mode, setMode] = useState<CreatorMode>(initialMode);
  const [step, setStep] = useState<CreatorStep>(
    initialMode === 'story' ? 'camera' : 'gallery',
  );

  // Content state
  const [caption, setCaption] = useState('');
  const [location, setLocation] = useState('');
  const [taggedPeople, setTaggedPeople] = useState('');
  const [externalLink, setExternalLink] = useState('');
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptA, setPollOptA] = useState('Yes');
  const [pollOptB, setPollOptB] = useState('No');
  const [visibility, setVisibility] = useState<'public' | 'followers' | 'close_friends'>('public');
  const [scheduledFor, setScheduledFor] = useState('');
  const [mediaUrls, setMediaUrls] = useState<string[]>([]);
  const [coverUrl, setCoverUrl] = useState('');
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadStatusText, setUploadStatusText] = useState<string>('Uploading…');
  const [activeMediaType, setActiveMediaType] = useState<'image' | 'video'>('image');
  const [durationSeconds, setDurationSeconds] = useState<number>(initialMode === 'story' ? 15 : 30);

  // Gallery picker UI state
  const [uploadedLibrary, setUploadedLibrary] = useState<
    Array<{ url: string; mediaType: 'image' | 'video'; coverUrl?: string }>
  >([]);
  const [multiSelect, setMultiSelect] = useState(false);
  const [galleryFilter, setGalleryFilter] = useState<'recents' | 'photos' | 'videos' | 'studio'>('recents');
  const [showDraftsSheet, setShowDraftsSheet] = useState(false);
  const [showTemplatesSheet, setShowTemplatesSheet] = useState(false);
  const [drafts, setDrafts] = useState<Reel[]>([]);

  // Story / Camera capture UI state
  const [flashOn, setFlashOn] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [boomerangMode, setBoomerangMode] = useState(false);
  const [layoutMode, setLayoutMode] = useState(false);
  const [toolsExpanded, setToolsExpanded] = useState(false);
  const [storyType, setStoryType] = useState<'text' | 'photo' | 'video' | 'poll'>('photo');
  const [storyBg, setStoryBg] = useState<'obsidian' | 'gold' | 'charcoal' | 'velvet'>('obsidian');
  const [closeFriendsOnly, setCloseFriendsOnly] = useState(false);
  const [selectedFilter, setSelectedFilter] = useState(FILTER_PRESETS[0]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  // Details UI toggles
  const [showTagInput, setShowTagInput] = useState(false);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [showPollInput, setShowPollInput] = useState(false);
  const [showLocationInput, setShowLocationInput] = useState(false);

  // Audio picker sheet state (Screenshot 4)
  const [showAudioSheet, setShowAudioSheet] = useState(false);
  const [audioSearch, setAudioSearch] = useState('');
  const [audioTab, setAudioTab] = useState<'for_you' | 'trending' | 'saved' | 'original'>('for_you');
  const [selectedAudio, setSelectedAudio] = useState<string>('Obsidian Pulse · STARKAR Sound Lab');
  const [selectedAudioTrackObj, setSelectedAudioTrackObj] = useState<AudioTrackItem | null>(
    STARKAR_AUDIO_CATALOG[0],
  );
  const [customAudioInput, setCustomAudioInput] = useState('');
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);
  const [customTracks, setCustomTracks] = useState<AudioTrackItem[]>([]);
  const [audioError, setAudioError] = useState('');
  const [storageReady, setStorageReady] = useState<{
    cloudinary: boolean;
    cloudflareR2: boolean;
  } | null>(null);

  // AI & submission state
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<string[]>([]);
  const [aiTone, setAiTone] = useState<'luxury' | 'minimal' | 'poetic' | 'bold'>('luxury');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Load real Reel drafts from Firestore
  useEffect(() => {
    if (!profile) return;
    const q = query(
      collection(db, 'reels'),
      where('authorId', '==', profile.uid),
      where('status', '==', 'draft'),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setDrafts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Reel, 'id'>) })));
      },
      () => {},
    );
    return unsub;
  }, [profile]);

  // Manage live camera stream when on camera step
  useEffect(() => {
    if (step !== 'camera' || mode === 'live' || storyType === 'text') {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      setCameraActive(false);
      return;
    }

    let cancelled = false;
    setCameraError('');
    if (navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ video: { facingMode }, audio: false })
        .then((stream) => {
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          streamRef.current = stream;
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play().catch(() => {});
          }
          setCameraActive(true);
        })
        .catch(() => {
          if (!cancelled) {
            setCameraActive(false);
            setCameraError('Camera unavailable or blocked — tap gallery or shutter to pick a photo.');
          }
        });
    } else {
      setCameraError('Camera API unavailable in this browser.');
    }

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [step, facingMode, mode, storyType]);

  // Check media storage configuration (Cloudflare R2 & Cloudinary) honestly from /api/health
  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data: { integrations?: { cloudinary?: boolean; cloudflareR2?: boolean } }) => {
        if (data?.integrations) {
          setStorageReady({
            cloudinary: Boolean(data.integrations.cloudinary),
            cloudflareR2: Boolean(data.integrations.cloudflareR2),
          });
        }
      })
      .catch(() => {});
  }, []);

  // Load live custom songs/audio managed from the platform catalog (refresh whenever audio sheet opens)
  useEffect(() => {
    if (!profile) return;
    invalidateAudioTracksCache();
    getDocs(query(collection(db, 'audio_tracks'), where('isActive', '==', true), limit(150)))
      .then((snap) => {
        const mapped: AudioTrackItem[] = snap.docs.map((d) => {
          const data = d.data() as Omit<CustomAudioTrack, 'id'>;
          return {
            id: d.id,
            title: data.title,
            artist: data.artist,
            duration: data.duration || '1:30',
            category: data.category || 'for_you',
            trending: Boolean(data.trending),
            coverGradient: data.coverGradient || 'from-[#18181D] via-[#5A4519] to-[#C9A24B]',
            bpm: data.bpm || 110,
            noteFreq: data.noteFreq || 220,
            audioUrl: data.audioUrl || undefined,
          };
        });
        setCustomTracks(mapped);
      })
      .catch(() => {});
  }, [profile, showAudioSheet]);

  // Cleanup audio on close
  useEffect(() => {
    return () => stopAudioPreview();
  }, []);

  const savedAudioIds = useMemo(
    () => new Set(privateData?.savedAudioIds || []),
    [privateData?.savedAudioIds],
  );

  const filteredTracks = useMemo(() => {
    const q = audioSearch.trim().toLowerCase();
    const combined = [...customTracks, ...STARKAR_AUDIO_CATALOG];
    return combined.filter((track) => {
      if (audioTab === 'saved' && !savedAudioIds.has(track.id)) return false;
      if (audioTab === 'trending' && !track.trending) return false;
      if (audioTab === 'original' && track.category !== 'original') return false;
      if (!q) return true;
      return (
        track.title.toLowerCase().includes(q) ||
        track.artist.toLowerCase().includes(q)
      );
    });
  }, [audioSearch, audioTab, savedAudioIds, customTracks]);

  const galleryItems = useMemo(() => {
    const studioItems = STUDIO_FRAMES.map((f) => ({
      url: f.url,
      mediaType: 'image' as const,
      coverUrl: f.url,
    }));
    if (galleryFilter === 'studio') return studioItems;
    if (galleryFilter === 'videos') return uploadedLibrary.filter((i) => i.mediaType === 'video');
    if (galleryFilter === 'photos') return [...uploadedLibrary.filter((i) => i.mediaType === 'image'), ...studioItems];
    return [...uploadedLibrary, ...studioItems];
  }, [galleryFilter, uploadedLibrary]);

  if (!profile) return null;

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 2800);
  };

  const handleModeSwitch = (next: CreatorMode) => {
    setError('');
    setMode(next);
    setEditingDraftId(null);
    if (next === 'story') {
      setDurationSeconds(15);
      setStep('camera');
      setStoryType('photo');
    } else if (next === 'live') {
      setStep('camera');
    } else {
      if (next === 'reel') setDurationSeconds(30);
      setStep('gallery');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 4);
    e.target.value = '';
    if (!files.length) return;
    setError('');
    try {
      const firstFile = files[0];
      const looksVideo =
        firstFile.type.startsWith('video/') ||
        /\.(mp4|mov|webm|m4v|mkv|avi|3gp)$/i.test(firstFile.name);
      if (looksVideo) {
        setUploadProgress(0);
        setUploadStatusText('Checking & preparing video (max 720p, 10MB)…');
        setActiveMediaType('video');
        const thumbPromise = extractVideoThumbnail(firstFile);
        const [downloadUrl, rawThumb] = await Promise.all([
          uploadReelVideoToR2(
            firstFile,
            (pct) => setUploadProgress(pct),
            (msg) => setUploadStatusText(msg),
          ),
          thumbPromise,
        ]);
        let resolvedCover: string = ASSETS.reelNightlife;
        if (rawThumb) {
          try {
            const thumbBlob = await (await fetch(rawThumb)).blob();
            resolvedCover = await uploadBlobPhotoToCloudinary(thumbBlob, 'starkar/photos', 'cover.jpg');
          } catch {
            resolvedCover = ASSETS.reelNightlife;
          }
        }
        setUploadedLibrary((prev) =>
          [{ url: downloadUrl, mediaType: 'video' as const, coverUrl: resolvedCover }, ...prev].slice(0, 24),
        );
        setMediaUrls([downloadUrl]);
        setCoverUrl(resolvedCover);
        if (mode === 'story') setStoryType('video');
        setUploadProgress(null);
        setStep('details');
      } else {
        setActiveMediaType('image');
        setUploadProgress(0);
        setUploadStatusText('Compressing photos (max 500KB) & uploading to Cloudinary…');
        const results: string[] = [];
        for (let i = 0; i < files.length; i++) {
          const url = await uploadPhotoToCloudinary(files[i], 'starkar/photos', (pct) => {
            const overall = Math.round(((i + pct / 100) / files.length) * 100);
            setUploadProgress(overall);
          });
          results.push(url);
        }
        setUploadedLibrary((prev) => [
          ...results.map((url) => ({ url, mediaType: 'image' as const, coverUrl: url })),
          ...prev,
        ].slice(0, 24));
        if (mode === 'post') {
          setMediaUrls((prev) => (multiSelect ? [...prev, ...results].slice(0, 4) : results.slice(0, 4)));
        } else {
          setMediaUrls([results[0]]);
          setCoverUrl(results[0]);
          if (mode === 'story') setStoryType('photo');
        }
        setUploadProgress(null);
        setStep('details');
      }
    } catch (err) {
      console.error('Composer upload failed:', err);
      setUploadProgress(null);
      setError(err instanceof Error ? err.message : 'Unable to upload media.');
    }
  };

  const handleCoverFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setUploadProgress(0);
      setUploadStatusText('Compressing cover (max 500KB)…');
      const uploadedUrl = await uploadPhotoToCloudinary(file, 'starkar/photos', (pct) =>
        setUploadProgress(pct),
      );
      setCoverUrl(uploadedUrl);
      setUploadProgress(null);
      flashNotice('Reel cover uploaded to Cloudinary.');
    } catch (err) {
      setUploadProgress(null);
      setError(err instanceof Error ? err.message : 'Unable to upload cover.');
    }
  };

  const handleCaptureShutter = () => {
    if (cameraActive && videoRef.current) {
      const video = videoRef.current;
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(video.videoWidth || 720, 720);
      canvas.height = Math.min(video.videoHeight || 960, 960);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          async (blob) => {
            if (!blob) return;
            try {
              setUploadProgress(10);
              setUploadStatusText('Uploading capture to Cloudinary…');
              const cloudUrl = await uploadBlobPhotoToCloudinary(blob, 'starkar/photos', 'capture.jpg');
              setUploadedLibrary((prev) =>
                [{ url: cloudUrl, mediaType: 'image' as const, coverUrl: cloudUrl }, ...prev].slice(0, 24),
              );
              setActiveMediaType('image');
              setMediaUrls([cloudUrl]);
              setCoverUrl(cloudUrl);
              setUploadProgress(null);
              setStep('details');
              if (boomerangMode) flashNotice('Boomerang frame captured.');
            } catch (err) {
              setUploadProgress(null);
              setError(err instanceof Error ? err.message : 'Camera upload failed.');
            }
          },
          'image/jpeg',
          0.78,
        );
        return;
      }
    }
    fileInputRef.current?.click();
  };

  const handleSelectGalleryItem = (item: { url: string; mediaType: 'image' | 'video'; coverUrl?: string }) => {
    if (multiSelect && mode === 'post' && item.mediaType === 'image') {
      setActiveMediaType('image');
      setMediaUrls((prev) =>
        prev.includes(item.url) ? prev.filter((x) => x !== item.url) : [...prev, item.url].slice(0, 4),
      );
      return;
    }
    setActiveMediaType(item.mediaType);
    setMediaUrls([item.url]);
    setCoverUrl(item.coverUrl || item.url);
    if (mode === 'story') setStoryType(item.mediaType === 'video' ? 'video' : 'photo');
    setStep('details');
  };

  const handleLoadDraft = (draft: Reel) => {
    setMode('reel');
    setEditingDraftId(draft.id);
    setActiveMediaType(draft.mediaType || (isVideoMedia(draft.mediaUrl) ? 'video' : 'image'));
    setMediaUrls([draft.mediaUrl]);
    setCoverUrl(draft.coverUrl || draft.mediaUrl);
    setCaption(draft.caption || '');
    setDurationSeconds(draft.durationSeconds || 30);
    setSelectedAudio(draft.audioTrack || 'Obsidian Pulse · STARKAR Sound Lab');
    setSelectedAudioTrackObj(
      draft.audioTrackId || draft.audioUrl
        ? {
            id: draft.audioTrackId || 'custom',
            title: (draft.audioTrack || 'Custom Audio').split(' · ')[0],
            artist: (draft.audioTrack || 'Creator').split(' · ')[1] || 'Creator',
            duration: '1:30',
            category: 'for_you',
            coverGradient: 'from-[#18181D] via-[#5A4519] to-[#C9A24B]',
            bpm: 110,
            noteFreq: 220,
            audioUrl: draft.audioUrl,
          }
        : STARKAR_AUDIO_CATALOG[0],
    );
    setLocation(draft.location || '');
    setTaggedPeople(draft.taggedPeople || '');
    setPollQuestion(draft.pollQuestion || '');
    setExternalLink(draft.externalLink || '');
    setShowDraftsSheet(false);
    setStep('details');
  };

  const handleDeleteDraft = async (draftId: string) => {
    try {
      await deleteDoc(doc(db, 'reels', draftId));
      flashNotice('Draft deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete draft.');
    }
  };

  const handleToggleSaveAudio = async (trackId: string) => {
    const current = privateData?.savedAudioIds || [];
    const next = current.includes(trackId)
      ? current.filter((id) => id !== trackId)
      : [trackId, ...current].slice(0, 100);
    await updatePrivatePrefs({ savedAudioIds: next });
  };

  const handleSelectTrack = (track: AudioTrackItem) => {
    setError('');
    setAudioError('');
    if (playingTrackId === track.id) {
      stopAudioPreview();
      setPlayingTrackId(null);
      return;
    }
    setSelectedAudio(`${track.title} · ${track.artist}`);
    setSelectedAudioTrackObj(track);
    if (track.audioUrl && !isValidRemoteAudioUrl(track.audioUrl)) {
      stopAudioPreview();
      setPlayingTrackId(null);
      setAudioError('Song URL invalid — this track cannot be played.');
      setError('Song URL invalid');
      return;
    }
    setPlayingTrackId(track.id);
    playTrackPreview(track, {
      onError: (msg) => {
        setPlayingTrackId(null);
        setAudioError(msg);
        setError(msg);
      },
    });
    if (!track.audioUrl && !STARKAR_AUDIO_CATALOG.some((c) => c.id === track.id)) {
      setAudioError('This song was published without an MP3 URL (playing fallback preview tone).');
    } else {
      flashNotice(`Audio selected: ${track.title}`);
    }
  };

  const handleGenerateAiCaption = async () => {
    const seed = caption.trim() || location.trim() || 'minimalist luxury creator moment';
    setAiBusy(true);
    setError('');
    try {
      const res = await fetch('/api/ai/caption', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: seed, tone: aiTone, language }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI service unavailable');
      setAiSuggestions(data.captions || []);
      if (Array.isArray(data.hashtags) && data.hashtags.length > 0 && !caption.includes('#')) {
        const tagStr = data.hashtags.map((h: string) => (h.startsWith('#') ? h : `#${h}`)).join(' ');
        setCaption((prev) => `${prev.trim()}${prev.trim() ? '\n\n' : ''}${tagStr}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate AI captions.');
    } finally {
      setAiBusy(false);
    }
  };

  const handlePublish = async (asDraft = false) => {
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'post') {
        if (!caption.trim() && mediaUrls.length === 0) {
          throw new Error('Add a caption or select a photo/video before publishing.');
        }
        const postType =
          activeMediaType === 'video'
            ? 'video'
            : mediaUrls.length > 1
              ? 'carousel'
              : mediaUrls.length === 1
                ? 'photo'
                : 'text';
        await addDoc(collection(db, 'posts'), {
          authorId: profile.uid,
          authorUsername: profile.username,
          authorDisplayName: profile.displayName,
          authorAvatarUrl: profile.avatarUrl || '',
          authorIsGoldenStar: Boolean(profile.isGoldenStar),
          authorIdentityVerified: Boolean(profile.identityVerified),
          postType,
          caption: caption.trim().slice(0, 2200),
          mediaUrls,
          hashtags: extractHashtags(caption),
          location: location.trim().slice(0, 80),
          visibility,
          likesCount: 0,
          commentsCount: 0,
          repostsCount: 0,
          savesCount: 0,
          status: scheduledFor ? 'scheduled' : 'published',
          scheduledFor: scheduledFor || '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'profiles', profile.uid), {
          postsCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      } else if (mode === 'reel') {
        const activeMedia = mediaUrls[0] || ASSETS.reelNightlife;
        const resolvedCover =
          coverUrl && !isVideoMedia(coverUrl) ? coverUrl : isVideoMedia(activeMedia) ? ASSETS.reelNightlife : activeMedia;
        const matchedTrack =
          selectedAudioTrackObj || resolveCatalogTrack(undefined, selectedAudio, customTracks);
        const directAudioUrl = (matchedTrack?.audioUrl || '').trim();
        if (directAudioUrl && !isValidRemoteAudioUrl(directAudioUrl)) {
          setError('Song URL invalid');
          setSubmitting(false);
          return;
        }
        const payload = {
          caption: caption.trim().slice(0, 1000),
          coverUrl: resolvedCover.slice(0, 180000),
          audioTrack: selectedAudio.trim().slice(0, 100),
          audioUrl: directAudioUrl.slice(0, 2000),
          audioTrackId: (matchedTrack?.id || '').slice(0, 128),
          durationSeconds: Math.min(60, Math.max(5, Number(durationSeconds) || 30)),
          location: location.trim().slice(0, 80),
          taggedPeople: taggedPeople.trim().slice(0, 200),
          pollQuestion: pollQuestion.trim().slice(0, 140),
          externalLink: externalLink.trim().slice(0, 200),
          hashtags: extractHashtags(caption),
          status: (asDraft ? 'draft' : 'published') as 'draft' | 'published',
          updatedAt: serverTimestamp(),
        };

        if (editingDraftId) {
          await updateDoc(doc(db, 'reels', editingDraftId), payload);
          if (!asDraft) {
            await updateDoc(doc(db, 'profiles', profile.uid), {
              reelsCount: increment(1),
              updatedAt: serverTimestamp(),
            });
          }
        } else {
          await addDoc(collection(db, 'reels'), {
            authorId: profile.uid,
            authorUsername: profile.username,
            authorDisplayName: profile.displayName,
            authorAvatarUrl: profile.avatarUrl || '',
            authorIsGoldenStar: Boolean(profile.isGoldenStar),
            mediaUrl: activeMedia,
            mediaType: activeMediaType,
            likesCount: 0,
            commentsCount: 0,
            sharesCount: 0,
            viewsCount: 0,
            ...payload,
            createdAt: serverTimestamp(),
          });
          if (!asDraft) {
            await updateDoc(doc(db, 'profiles', profile.uid), {
              reelsCount: increment(1),
              updatedAt: serverTimestamp(),
            });
          }
        }
      } else if (mode === 'story') {
        const expires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        const finalStoryType =
          storyType === 'text'
            ? 'text'
            : storyType === 'poll'
              ? 'poll'
              : activeMediaType === 'video'
                ? 'video'
                : 'photo';
        const matchedStoryTrack =
          selectedAudioTrackObj || resolveCatalogTrack(undefined, selectedAudio, customTracks);
        const directStoryAudioUrl = (matchedStoryTrack?.audioUrl || '').trim();
        if (directStoryAudioUrl && !isValidRemoteAudioUrl(directStoryAudioUrl)) {
          setError('Song URL invalid');
          setSubmitting(false);
          return;
        }
        await addDoc(collection(db, 'stories'), {
          authorId: profile.uid,
          authorUsername: profile.username,
          authorDisplayName: profile.displayName,
          authorAvatarUrl: profile.avatarUrl || '',
          authorIsGoldenStar: Boolean(profile.isGoldenStar),
          storyType: finalStoryType,
          textContent: caption.trim().slice(0, 280),
          mediaUrl: finalStoryType === 'text' ? '' : mediaUrls[0] || '',
          audioTrack: selectedAudio.trim().slice(0, 100),
          audioUrl: directStoryAudioUrl.slice(0, 2000),
          durationSeconds: Math.min(40, Math.max(5, Number(durationSeconds) || 15)),
          bgTheme: storyBg,
          pollQuestion: finalStoryType === 'poll' ? pollQuestion.trim().slice(0, 140) : '',
          pollOptions:
            finalStoryType === 'poll'
              ? [
                  { label: pollOptA.trim() || 'Yes', votes: 0 },
                  { label: pollOptB.trim() || 'No', votes: 0 },
                ]
              : [],
          closeFriendsOnly,
          viewersCount: 0,
          expiresAt: expires,
          createdAt: serverTimestamp(),
        });
      }
      stopAudioPreview();
      onCreated?.();
      onClose();
    } catch (err) {
      if (err instanceof Error && err.message.includes('permission')) {
        handleFirestoreError(
          err,
          OperationType.CREATE,
          mode === 'post' ? 'posts' : mode === 'reel' ? 'reels' : 'stories',
        );
      }
      setError(err instanceof Error ? err.message : 'Unable to save content.');
    } finally {
      setSubmitting(false);
    }
  };

  const renderModeBar = (darkSurface = true) => (
    <div
      className={`flex items-center justify-center gap-5 px-5 py-2.5 rounded-full backdrop-blur-md ${
        darkSurface
          ? 'bg-[#18191D]/95 border border-white/10 text-neutral-400'
          : 'bg-neutral-900/90 text-neutral-400'
      }`}
    >
      {(['post', 'story', 'reel', 'live'] as CreatorMode[]).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => handleModeSwitch(m)}
          className={`text-[11px] font-semibold tracking-[0.14em] uppercase transition-colors ${
            mode === m ? 'text-white' : 'hover:text-neutral-200'
          }`}
        >
          {m}
        </button>
      ))}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-0 sm:p-4">
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        multiple={mode === 'post'}
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple={mode === 'post'}
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/*"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={coverInputRef}
        type="file"
        accept="image/*"
        onChange={handleCoverFileChange}
        className="hidden"
      />

      <div className="relative w-full h-full sm:h-[90vh] sm:max-w-[440px] sm:rounded-[28px] overflow-hidden flex flex-col bg-[#0B0B0E] text-white shadow-2xl border border-white/10">
        {uploadProgress !== null && (
          <div className="absolute inset-0 z-50 bg-black/80 flex flex-col items-center justify-center p-6 space-y-4">
            <p className="text-sm font-semibold text-[#E7C97A] text-center">{uploadStatusText} {uploadProgress}%</p>
            <div className="w-full max-w-xs bg-neutral-800 rounded-full h-2 overflow-hidden border border-white/10">
              <div className="bg-[#C9A24B] h-full transition-all duration-200" style={{ width: `${uploadProgress}%` }} />
            </div>
          </div>
        )}
        {notice && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 z-40 px-3.5 py-2 rounded-full bg-[#C9A24B] text-[#09090B] text-[11px] font-semibold shadow-lg whitespace-nowrap">
            {notice}
          </div>
        )}

        {/* ═══════════════════════════════════════════════════ */}
        {/* STEP 1: GALLERY PICKER (Photo + Video + Studio)     */}
        {/* ═══════════════════════════════════════════════════ */}
        {step === 'gallery' && (
          <div className="flex flex-col h-full bg-[#09090B] text-white">
            {/* Top Bar */}
            <div className="flex items-center justify-between px-4 py-3.5">
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/10"
              >
                <X className="w-6 h-6" />
              </button>
              <h2 className="text-base font-semibold">
                {mode === 'reel' ? 'New reel' : mode === 'post' ? 'New post' : 'New story'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigate?.('settings');
                }}
                aria-label="Creator settings"
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/10"
              >
                <Settings className="w-5 h-5" />
              </button>
            </div>

            {/* Direct Photo & Video Upload Buttons + Drafts & Templates */}
            <div className="grid grid-cols-2 gap-2 px-4 pb-2.5">
              <button
                type="button"
                disabled={uploadProgress !== null}
                onClick={() => {
                  setError('');
                  photoInputRef.current?.click();
                }}
                className="h-10 rounded-xl bg-[#1A1B20] border border-white/15 hover:border-[#C9A24B] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <ImageIcon className="w-4 h-4 text-[#E7C97A]" />
                Choose Photo
              </button>
              <button
                type="button"
                disabled={uploadProgress !== null}
                onClick={() => {
                  setError('');
                  videoInputRef.current?.click();
                }}
                className="h-10 rounded-xl gold-gradient-bg text-[#09090B] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-50"
              >
                <Film className="w-4 h-4" />
                Choose Video
              </button>
            </div>

            {storageReady && (!storageReady.cloudflareR2 || !storageReady.cloudinary) && (
              <div className="mx-4 mb-2.5 px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/35 text-[11px] text-amber-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  {!storageReady.cloudflareR2 && !storageReady.cloudinary
                    ? 'Video & photo uploads require adding Cloudflare R2 and Cloudinary keys in Settings > Secrets.'
                    : !storageReady.cloudflareR2
                      ? 'Video upload requires Cloudflare R2 keys (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, R2_PUBLIC_BASE_URL) in Settings > Secrets.'
                      : 'Photo upload requires Cloudinary keys in Settings > Secrets.'}
                </span>
              </div>
            )}

            {error && (
              <div className="mx-4 mb-2.5 px-3 py-2.5 rounded-xl bg-red-500/15 border border-red-400/40 text-[11px] text-red-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span className="flex-1 break-words">{error}</span>
                <button
                  type="button"
                  onClick={() => setError('')}
                  className="text-red-300 hover:text-white shrink-0"
                  aria-label="Dismiss error"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 px-4 pb-3 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setShowDraftsSheet(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1A1B20] border border-white/10 text-xs font-medium hover:bg-[#23242B] shrink-0"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-[#E7C97A]" />
                <span className="tabular-nums">Drafts · {drafts.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowTemplatesSheet(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1A1B20] border border-white/10 text-xs font-medium hover:bg-[#23242B] shrink-0"
              >
                <CopyPlus className="w-3.5 h-3.5 text-[#E7C97A]" />
                <span>Templates</span>
              </button>
              {mode === 'post' && (
                <button
                  type="button"
                  onClick={() => setMultiSelect((prev) => !prev)}
                  className={`ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors shrink-0 ${
                    multiSelect
                      ? 'bg-white text-[#09090B] border-white'
                      : 'bg-[#1A1B20] text-white border-white/15'
                  }`}
                >
                  <Square className="w-3.5 h-3.5" />
                  Select
                </button>
              )}
            </div>

            {/* Gallery Filter Bar: All | Photos | Videos | Studio */}
            <div className="flex items-center gap-1.5 px-4 pb-2.5 overflow-x-auto no-scrollbar">
              {([
                { id: 'recents', label: 'All Media' },
                { id: 'photos', label: 'Photos' },
                { id: 'videos', label: 'Videos' },
                { id: 'studio', label: 'Studio' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setGalleryFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                    galleryFilter === tab.id
                      ? 'bg-white text-[#09090B]'
                      : 'bg-[#1A1B20] text-neutral-300 hover:bg-[#24262E]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* 3-Column Grid (First tile = Camera!) */}
            <div className="flex-1 overflow-y-auto px-0.5 pb-24">
              <div className="grid grid-cols-3 gap-0.5">
                <button
                  type="button"
                  onClick={() => setStep('camera')}
                  className="aspect-[3/4] bg-[#16171B] flex flex-col items-center justify-center gap-2 hover:bg-[#202127] transition-colors"
                >
                  <Camera className="w-8 h-8 text-white" />
                  <span className="text-[11px] text-neutral-400">Camera</span>
                </button>

                {galleryItems.map((item, idx) => {
                  const selectedIdx = mediaUrls.indexOf(item.url);
                  return (
                    <button
                      key={`${idx}-${item.url.slice(0, 18)}`}
                      type="button"
                      onClick={() => handleSelectGalleryItem(item)}
                      className="relative aspect-[3/4] overflow-hidden bg-neutral-900 group"
                    >
                      <img
                        src={item.coverUrl || item.url}
                        alt={`Media frame ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      {item.mediaType === 'video' && (
                        <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-semibold text-[#E7C97A] inline-flex items-center gap-1">
                          <Play className="w-2.5 h-2.5 fill-[#E7C97A]" /> Video
                        </span>
                      )}
                      {multiSelect && (
                        <span
                          className={`absolute top-2 right-2 w-6 h-6 rounded-full border-2 flex items-center justify-center text-[11px] font-bold ${
                            selectedIdx >= 0
                              ? 'bg-[#C9A24B] border-[#C9A24B] text-[#09090B]'
                              : 'bg-black/40 border-white/80 text-white'
                          }`}
                        >
                          {selectedIdx >= 0 ? selectedIdx + 1 : ''}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {galleryFilter === 'videos' && galleryItems.length === 0 && (
                <div className="py-12 px-6 text-center text-xs text-neutral-400 space-y-3">
                  <p>No videos chosen yet. Tap Choose Video above to select a video from your device.</p>
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="px-4 py-2 rounded-xl gold-gradient-bg text-[#09090B] font-semibold"
                  >
                    Pick Video from Device
                  </button>
                </div>
              )}
            </div>

            {/* Continue bar when multi-selecting */}
            {multiSelect && mediaUrls.length > 0 && (
              <div className="absolute bottom-20 left-4 right-4 z-20">
                <button
                  type="button"
                  onClick={() => setStep('details')}
                  className="w-full py-3 rounded-xl gold-gradient-bg text-[#09090B] text-xs font-semibold shadow-xl"
                >
                  Next ({mediaUrls.length} selected)
                </button>
              </div>
            )}

            {/* Floating Mode Bar */}
            <div className="absolute bottom-5 inset-x-0 flex justify-center z-20">
              {renderModeBar(true)}
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════ */}
        {/* STEP 2: FULL-SCREEN STORY / CAMERA (Screenshot 3)   */}
        {/* ═══════════════════════════════════════════════════ */}
        {step === 'camera' && (
          <div className="relative flex flex-col h-full bg-[#050507] text-white">
            {/* Background: Live Camera / Text Backdrop / Honest LIVE notice */}
            {mode === 'live' ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center bg-gradient-to-b from-[#111118] via-[#09090B] to-black">
                <div className="w-16 h-16 rounded-full bg-[#C9A24B]/15 border border-[#C9A24B]/40 flex items-center justify-center mb-4">
                  <Radio className="w-7 h-7 text-[#E7C97A]" />
                </div>
                <h3 className="font-display text-3xl font-semibold mb-2">STARKAR Live</h3>
                <p className="text-xs text-neutral-400 leading-relaxed mb-6">
                  Real-time RTMP / WebRTC broadcasting requires connecting a live streaming server (such as LiveKit or Cloudflare Stream). Create a Story or Reel right now instead.
                </p>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleModeSwitch('reel')}
                    className="px-5 py-2.5 rounded-full gold-gradient-bg text-[#09090B] text-xs font-semibold"
                  >
                    Create Reel
                  </button>
                  <button
                    type="button"
                    onClick={() => handleModeSwitch('story')}
                    className="px-5 py-2.5 rounded-full bg-white/10 text-white text-xs font-medium"
                  >
                    Create Story
                  </button>
                </div>
              </div>
            ) : storyType === 'text' ? (
              <div
                className={`absolute inset-0 flex flex-col items-center justify-center p-8 ${
                  storyBg === 'gold'
                    ? 'bg-gradient-to-br from-[#5A4519] via-[#C9A24B] to-[#3B2B0C] text-[#09090B]'
                    : storyBg === 'charcoal'
                    ? 'bg-gradient-to-br from-[#27272A] to-[#09090B]'
                    : storyBg === 'velvet'
                    ? 'bg-gradient-to-br from-[#312E81] via-[#1E1B4B] to-[#09090B]'
                    : 'bg-gradient-to-br from-[#18181D] to-black'
                }`}
              >
                <textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  maxLength={280}
                  rows={4}
                  placeholder="Type something for your 24h story…"
                  className="w-full bg-transparent text-center text-2xl font-display font-semibold placeholder:opacity-50 focus:outline-none resize-none"
                />
                <div className="flex items-center gap-2 mt-6">
                  {(['obsidian', 'gold', 'charcoal', 'velvet'] as const).map((bg) => (
                    <button
                      key={bg}
                      type="button"
                      onClick={() => setStoryBg(bg)}
                      className={`px-3 py-1 rounded-full text-[11px] capitalize border ${
                        storyBg === bg ? 'bg-white text-[#09090B] border-white' : 'border-white/30 text-white/80'
                      }`}
                    >
                      {bg}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`absolute inset-0 w-full h-full object-cover ${selectedFilter.css} ${
                    flashOn ? 'brightness-110' : ''
                  }`}
                />
                {layoutMode && (
                  <div className="absolute inset-0 pointer-events-none grid grid-cols-2 grid-rows-2">
                    <div className="border-r border-b border-white/25" />
                    <div className="border-b border-white/25" />
                    <div className="border-r border-white/25" />
                    <div />
                  </div>
                )}
                {!cameraActive && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center px-10 text-center pointer-events-none">
                    <p className="text-xs text-neutral-400">
                      {cameraError || 'Starting camera preview…'}
                    </p>
                  </div>
                )}
              </>
            )}

            {/* Top Camera Bar (Screenshot 3) */}
            <div className="relative z-10 flex items-center justify-between px-4 py-4">
              <button
                type="button"
                onClick={onClose}
                aria-label="Close camera"
                className="w-10 h-10 rounded-full flex items-center justify-center bg-black/30 backdrop-blur-sm"
              >
                <X className="w-6 h-6" />
              </button>

              {mode !== 'live' && (
                <button
                  type="button"
                  onClick={() => setFlashOn((prev) => !prev)}
                  aria-label="Toggle flash"
                  className="w-10 h-10 rounded-full flex items-center justify-center bg-black/30 backdrop-blur-sm"
                >
                  {flashOn ? <Zap className="w-5 h-5 text-[#E7C97A]" /> : <ZapOff className="w-5 h-5" />}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigate?.('settings');
                }}
                aria-label="Camera settings"
                className="w-10 h-10 rounded-full flex items-center justify-center bg-black/30 backdrop-blur-sm"
              >
                <Settings className="w-5 h-5" />
              </button>
            </div>

            {error && (
              <div className="relative z-20 mx-4 px-3 py-2 rounded-xl bg-red-600/85 border border-red-300/40 text-[11px] text-white flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="flex-1 break-words">{error}</span>
                <button type="button" onClick={() => setError('')} aria-label="Dismiss error">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Left Vertical Tools (Screenshot 3: Aa Create, ∞ Boomerang, Layout, v) */}
            {mode !== 'live' && (
              <div className="relative z-10 flex flex-col gap-5 px-5 my-auto w-fit">
                <button
                  type="button"
                  onClick={() => setStoryType((prev) => (prev === 'text' ? 'photo' : 'text'))}
                  className="flex items-center gap-3 text-left"
                >
                  <span className="w-7 text-center font-display text-2xl font-semibold">Aa</span>
                  <span className="text-sm font-medium">{storyType === 'text' ? 'Camera' : 'Create'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setBoomerangMode((prev) => !prev);
                    flashNotice(!boomerangMode ? 'Boomerang burst ready.' : 'Standard capture.');
                  }}
                  className={`flex items-center gap-3 text-left ${boomerangMode ? 'text-[#E7C97A]' : ''}`}
                >
                  <span className="w-7 flex justify-center">
                    <InfinityIcon className="w-6 h-6" />
                  </span>
                  <span className="text-sm font-medium">Boomerang</span>
                </button>

                <button
                  type="button"
                  onClick={() => setLayoutMode((prev) => !prev)}
                  className={`flex items-center gap-3 text-left ${layoutMode ? 'text-[#E7C97A]' : ''}`}
                >
                  <span className="w-7 flex justify-center">
                    <Grid2x2 className="w-5 h-5" />
                  </span>
                  <span className="text-sm font-medium">Layout</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowAudioSheet(true)}
                  className="flex items-center gap-3 text-left"
                >
                  <span className="w-7 flex justify-center">
                    <Music2 className="w-5 h-5 text-[#E7C97A]" />
                  </span>
                  <span className="text-sm font-medium">Audio</span>
                </button>

                {toolsExpanded && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setStoryType('poll');
                        setStep('details');
                      }}
                      className="flex items-center gap-3 text-left"
                    >
                      <span className="w-7 flex justify-center">
                        <ListFilter className="w-5 h-5" />
                      </span>
                      <span className="text-sm font-medium">Poll sticker</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCloseFriendsOnly((prev) => !prev);
                        flashNotice(!closeFriendsOnly ? 'Close Friends only.' : 'Public Story.');
                      }}
                      className={`flex items-center gap-3 text-left ${closeFriendsOnly ? 'text-emerald-400' : ''}`}
                    >
                      <span className="w-7 flex justify-center">
                        <Users className="w-5 h-5" />
                      </span>
                      <span className="text-sm font-medium">
                        {closeFriendsOnly ? 'Close Friends' : 'All followers'}
                      </span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setToolsExpanded((prev) => !prev)}
                  className="w-7 flex justify-center opacity-85 hover:opacity-100"
                  aria-label="Toggle more tools"
                >
                  {toolsExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                </button>
              </div>
            )}

            {/* Bottom Shutter & Effect Circles (Screenshot 3) */}
            <div className="relative z-10 mt-auto pb-5 px-5 space-y-5">
              {mode !== 'live' && (
                <div className="flex items-center justify-center gap-4">
                  {FILTER_PRESETS.slice(0, 2).map((fp) => (
                    <button
                      key={fp.id}
                      type="button"
                      onClick={() => setSelectedFilter(fp)}
                      title={fp.label}
                      className={`w-12 h-12 rounded-full bg-gradient-to-br ${fp.swatch} border-2 transition-transform ${
                        selectedFilter.id === fp.id ? 'border-[#E7C97A] scale-110' : 'border-white/30'
                      }`}
                    />
                  ))}

                  {storyType === 'text' ? (
                    <button
                      type="button"
                      onClick={() => handlePublish(false)}
                      disabled={submitting}
                      className="w-20 h-20 rounded-full border-4 border-white bg-[#C9A24B] text-[#09090B] flex items-center justify-center font-semibold text-xs shadow-2xl"
                    >
                      {submitting ? '…' : 'Share'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleCaptureShutter}
                      aria-label="Capture"
                      className="w-20 h-20 rounded-full border-[4px] border-white p-1 flex items-center justify-center active:scale-95 transition-transform"
                    >
                      <span className="w-full h-full rounded-full bg-white" />
                    </button>
                  )}

                  {FILTER_PRESETS.slice(2, 4).map((fp) => (
                    <button
                      key={fp.id}
                      type="button"
                      onClick={() => setSelectedFilter(fp)}
                      title={fp.label}
                      className={`w-12 h-12 rounded-full bg-gradient-to-br ${fp.swatch} border-2 transition-transform ${
                        selectedFilter.id === fp.id ? 'border-[#E7C97A] scale-110' : 'border-white/30'
                      }`}
                    />
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setStep('gallery')}
                  aria-label="Open gallery"
                  className="w-10 h-10 rounded-xl overflow-hidden border border-white/50 bg-[#1A1B20] shrink-0"
                >
                  <img
                    src={uploadedLibrary[0]?.coverUrl || uploadedLibrary[0]?.url || ASSETS.editorialArch}
                    alt="Gallery"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </button>

                {renderModeBar(true)}

                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'))
                  }
                  aria-label="Flip camera"
                  className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center shrink-0"
                >
                  <RefreshCw className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════ */}
        {/* STEP 3: NEW REEL / POST / STORY DETAILS (Screen 5)  */}
        {/* ═══════════════════════════════════════════════════ */}
        {step === 'details' && (
          <div className="flex flex-col h-full bg-white dark:bg-[#0D0D10] text-neutral-900 dark:text-neutral-100">
            {/* Top Bar */}
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-neutral-100 dark:border-neutral-800/80">
              <button
                type="button"
                onClick={() => setStep(mode === 'story' ? 'camera' : 'gallery')}
                aria-label="Back"
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-900"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h2 className="text-base font-semibold">
                {mode === 'reel' ? 'New reel' : mode === 'story' ? 'New story' : 'New post'}
              </h2>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5 pb-28">
              {/* Centered Vertical Preview Card (Supports Video & Image) */}
              <div className="relative w-44 aspect-[9/14] mx-auto rounded-2xl overflow-hidden bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-lg">
                {activeMediaType === 'video' && mediaUrls[0] ? (
                  <video
                    src={mediaUrls[0]}
                    poster={coverUrl && !isVideoMedia(coverUrl) ? coverUrl : undefined}
                    playsInline
                    controls
                    loop
                    className={`w-full h-full object-cover ${selectedFilter.css}`}
                  />
                ) : (
                  <img
                    src={coverUrl || mediaUrls[0] || ASSETS.reelNightlife}
                    alt="Preview"
                    referrerPolicy="no-referrer"
                    className={`w-full h-full object-cover ${selectedFilter.css}`}
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/30 pointer-events-none" />
                <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-sm text-[11px] font-medium text-white pointer-events-none">
                  {activeMediaType === 'video' ? 'Video Preview' : 'Preview'}
                </span>
                <button
                  type="button"
                  onClick={() => coverInputRef.current?.click()}
                  className="absolute bottom-2.5 left-2.5 px-3 py-1 rounded-full bg-black/75 backdrop-blur-sm text-[11px] font-semibold text-white hover:bg-black"
                >
                  Edit cover
                </button>
              </div>

              {/* Caption Box */}
              <div className="space-y-2.5">
                <textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  rows={3}
                  maxLength={mode === 'story' ? 280 : mode === 'reel' ? 1000 : 2200}
                  placeholder="Write a caption and add hashtags..."
                  className="w-full bg-transparent text-sm placeholder:text-neutral-400 focus:outline-none resize-none"
                />

                {/* Quick Chips: # Hashtags, Poll, Prompt (Screenshot 5) */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setCaption((prev) =>
                        `${prev.trim()}${prev.trim() ? ' ' : ''}#STARKAR #Trending #Reels `,
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-[#18181D] text-xs font-medium hover:bg-neutral-200 dark:hover:bg-neutral-800"
                  >
                    <Hash className="w-3.5 h-3.5" />
                    Hashtags
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPollInput((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                      showPollInput
                        ? 'bg-[#C9A24B]/15 text-[#A98230] dark:text-[#E7C97A]'
                        : 'bg-neutral-100 dark:bg-[#18181D]'
                    }`}
                  >
                    <ListFilter className="w-3.5 h-3.5" />
                    Poll
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const starter = PROMPT_STARTERS[Math.floor(Math.random() * PROMPT_STARTERS.length)];
                      setCaption((prev) => `${prev.trim()}${prev.trim() ? '\n' : ''}${starter}`);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-[#18181D] text-xs font-medium hover:bg-neutral-200 dark:hover:bg-neutral-800"
                  >
                    <MessageSquareText className="w-3.5 h-3.5" />
                    Prompt
                  </button>
                  {mode !== 'story' && (
                    <button
                      type="button"
                      onClick={handleGenerateAiCaption}
                      disabled={aiBusy}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#C9A24B]/40 text-xs font-medium text-[#A98230] dark:text-[#E7C97A]"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {aiBusy ? 'Drafting…' : 'AI Caption'}
                    </button>
                  )}
                </div>

                {aiSuggestions.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-[#16161B] border border-neutral-200 dark:border-neutral-800 space-y-1.5">
                    {aiSuggestions.map((s, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setCaption(s);
                          setAiSuggestions([]);
                        }}
                        className="w-full text-left p-2 rounded-lg text-xs hover:bg-neutral-200/70 dark:hover:bg-neutral-800"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}

                {showPollInput && (
                  <div className="p-3 rounded-xl bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 space-y-2">
                    <input
                      value={pollQuestion}
                      onChange={(e) => setPollQuestion(e.target.value)}
                      maxLength={140}
                      placeholder="Ask viewers a poll question…"
                      className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0D0D10] border border-neutral-200 dark:border-neutral-800 text-xs"
                    />
                    {mode === 'story' && (
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          value={pollOptA}
                          onChange={(e) => setPollOptA(e.target.value)}
                          placeholder="Option 1"
                          className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#0D0D10] border border-neutral-200 dark:border-neutral-800 text-xs"
                        />
                        <input
                          value={pollOptB}
                          onChange={(e) => setPollOptB(e.target.value)}
                          placeholder="Option 2"
                          className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#0D0D10] border border-neutral-200 dark:border-neutral-800 text-xs"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Rows matching Screenshot 5 */}
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80 border-t border-neutral-100 dark:border-neutral-800/80">
                {/* Audio Row */}
                {mode !== 'post' && (
                  <div className="py-3.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAudioError('');
                        setShowAudioSheet(true);
                      }}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      <Music2 className="w-5 h-5 text-[#C9A24B] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium">Audio</p>
                        <p className="text-xs text-neutral-500 truncate">{selectedAudio}</p>
                      </div>
                    </button>
                    {selectedAudioTrackObj && (
                      <button
                        type="button"
                        onClick={() => handleSelectTrack(selectedAudioTrackObj)}
                        aria-label={
                          playingTrackId === selectedAudioTrackObj.id
                            ? 'Pause selected song'
                            : 'Preview selected song'
                        }
                        className="w-8 h-8 rounded-full bg-[#C9A24B]/15 border border-[#C9A24B]/40 text-[#C9A24B] flex items-center justify-center shrink-0 hover:bg-[#C9A24B]/25"
                      >
                        {playingTrackId === selectedAudioTrackObj.id ? (
                          <Pause className="w-3.5 h-3.5 fill-current" />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setAudioError('');
                        setShowAudioSheet(true);
                      }}
                      aria-label="Open audio picker"
                      className="p-1 text-neutral-400 shrink-0"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Duration Selector (Story: 5-40s | Reel: 5s-1 min) */}
                {(mode === 'story' || mode === 'reel') && (
                  <div className="py-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <Clock className="w-5 h-5 text-[#C9A24B]" />
                        <span className="text-sm font-medium">
                          {mode === 'story' ? 'Story duration' : 'Reel duration'}
                        </span>
                      </div>
                      <span className="text-xs font-semibold text-[#C9A24B] tabular-nums">
                        {durationSeconds === 60 ? '1 min (60s)' : `${durationSeconds} sec`}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(mode === 'story'
                        ? [5, 10, 15, 20, 25, 30, 40]
                        : [5, 10, 15, 20, 25, 30, 40, 60]
                      ).map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => setDurationSeconds(sec)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                            durationSeconds === sec
                              ? 'bg-[#C9A24B] text-[#09090B] border-[#C9A24B]'
                              : 'bg-neutral-50 dark:bg-[#18181D] border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300'
                          }`}
                        >
                          {sec === 60 ? '1 min' : `${sec}s`}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Tag People */}
                <div className="py-3.5 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setShowTagInput((prev) => !prev)}
                    className="w-full flex items-center justify-between text-left"
                  >
                    <div className="flex items-center gap-3">
                      <Tag className="w-5 h-5 text-neutral-600 dark:text-neutral-300" />
                      <span className="text-sm font-medium">Tag people</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {taggedPeople && (
                        <span className="text-xs text-neutral-500 truncate max-w-[120px]">{taggedPeople}</span>
                      )}
                      <ChevronRight className="w-4 h-4 text-neutral-400" />
                    </div>
                  </button>
                  {showTagInput && (
                    <input
                      value={taggedPeople}
                      onChange={(e) => setTaggedPeople(e.target.value)}
                      maxLength={200}
                      placeholder="@friend1, @friend2"
                      className="w-full px-3 py-2 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
                    />
                  )}
                </div>

                {/* Add Location + Quick Pills (Screenshot 5) */}
                <div className="py-3.5 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setShowLocationInput((prev) => !prev)}
                    className="w-full flex items-center justify-between text-left"
                  >
                    <div className="flex items-center gap-3">
                      <MapPin className="w-5 h-5 text-neutral-600 dark:text-neutral-300" />
                      <span className="text-sm font-medium">
                        {location ? location : 'Add location'}
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-400" />
                  </button>

                  <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                    {QUICK_LOCATIONS.map((loc) => (
                      <button
                        key={loc}
                        type="button"
                        onClick={() => setLocation(loc)}
                        className={`px-3 py-1.5 rounded-lg text-xs whitespace-nowrap border transition-colors ${
                          location === loc
                            ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 border-transparent font-medium'
                            : 'bg-neutral-50 dark:bg-[#18181D] border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300'
                        }`}
                      >
                        {loc}
                      </button>
                    ))}
                  </div>

                  {showLocationInput && (
                    <input
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      maxLength={80}
                      placeholder="Type custom city or place…"
                      className="w-full px-3 py-2 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
                    />
                  )}

                  <p className="text-[11px] text-neutral-500 leading-relaxed">
                    People you share this content with can see the location you tag.
                  </p>
                </div>

                {/* Add Link (Screenshot 5 — branded for STARKAR Gold) */}
                <div className="py-3.5 space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowLinkInput((prev) => !prev)}
                    className="w-full flex items-center justify-between text-left"
                  >
                    <div className="flex items-center gap-3">
                      <Link2 className="w-5 h-5 text-neutral-600 dark:text-neutral-300" />
                      <div>
                        <p className="text-sm font-medium">Add link</p>
                        <p className="text-[11px] text-neutral-500">
                          Try{' '}
                          <span className="text-[#A98230] dark:text-[#E7C97A] font-medium">
                            STARKAR Gold
                          </span>
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-400" />
                  </button>
                  {showLinkInput && (
                    <input
                      value={externalLink}
                      onChange={(e) => setExternalLink(e.target.value)}
                      maxLength={200}
                      placeholder="https://your-link.com"
                      className="w-full px-3 py-2 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
                    />
                  )}
                </div>

                {/* Post Schedule & Audience */}
                {mode === 'post' && (
                  <div className="py-3.5 grid grid-cols-2 gap-2.5">
                    <div className="relative">
                      <Calendar className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="datetime-local"
                        value={scheduledFor}
                        onChange={(e) => setScheduledFor(e.target.value)}
                        className="w-full pl-8 pr-2 py-2 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-[11px]"
                      />
                    </div>
                    <select
                      value={visibility}
                      onChange={(e) =>
                        setVisibility(e.target.value as 'public' | 'followers' | 'close_friends')
                      }
                      className="px-3 py-2 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
                    >
                      <option value="public">Public</option>
                      <option value="followers">Followers</option>
                      <option value="close_friends">Close Friends</option>
                    </select>
                  </div>
                )}

                {mode === 'story' && (
                  <label className="py-3.5 flex items-center justify-between text-xs cursor-pointer">
                    <span className="font-medium text-sm">Close Friends only</span>
                    <input
                      type="checkbox"
                      checked={closeFriendsOnly}
                      onChange={(e) => setCloseFriendsOnly(e.target.checked)}
                      className="w-4 h-4 accent-[#C9A24B]"
                    />
                  </label>
                )}
              </div>

              {error && (
                <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl px-3.5 py-2.5">
                  {error}
                </p>
              )}
            </div>

            {/* Bottom Sticky Bar: Save draft | Share (Screenshot 5) */}
            <div className="absolute bottom-0 inset-x-0 px-4 py-3.5 bg-white/95 dark:bg-[#0D0D10]/95 backdrop-blur-md border-t border-neutral-100 dark:border-neutral-800 flex items-center gap-3">
              {mode === 'reel' ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handlePublish(true)}
                  className="flex-1 py-3 rounded-xl bg-neutral-100 dark:bg-[#1A1B20] text-sm font-semibold hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-60"
                >
                  Save draft
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStep(mode === 'story' ? 'camera' : 'gallery')}
                  className="flex-1 py-3 rounded-xl bg-neutral-100 dark:bg-[#1A1B20] text-sm font-semibold"
                >
                  Back
                </button>
              )}
              <button
                type="button"
                disabled={submitting}
                onClick={() => handlePublish(false)}
                className="flex-1 py-3 rounded-xl gold-gradient-bg text-[#09090B] text-sm font-semibold hover:opacity-95 disabled:opacity-60"
              >
                {submitting ? 'Sharing…' : scheduledFor && mode === 'post' ? 'Schedule' : 'Share'}
              </button>
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════ */}
        {/* AUDIO / MUSIC PICKER BOTTOM SHEET (Screenshot 4)    */}
        {/* ═══════════════════════════════════════════════════ */}
        {showAudioSheet && (
          <div className="absolute inset-0 z-50 bg-black/60 flex items-end">
            <div className="w-full h-[78%] rounded-t-3xl bg-[#1C1D21] text-white flex flex-col overflow-hidden border-t border-white/10">
              {/* Drag Handle */}
              <div className="pt-2.5 pb-1 flex justify-center">
                <span className="w-10 h-1 rounded-full bg-white/30" />
              </div>

              {/* Header + Search */}
              <div className="px-4 py-2.5 flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={audioSearch}
                    onChange={(e) => setAudioSearch(e.target.value)}
                    placeholder="Search..."
                    className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#2A2C32] text-sm text-white placeholder:text-neutral-400 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    stopAudioPreview();
                    setPlayingTrackId(null);
                    setShowAudioSheet(false);
                  }}
                  className="px-3 py-2 text-xs font-semibold text-[#E7C97A]"
                >
                  Done
                </button>
              </div>

              {/* Tabs: For you | Trending | Saved | Original audio */}
              <div className="flex items-center gap-2 px-4 pb-3 overflow-x-auto no-scrollbar">
                {[
                  { id: 'for_you' as const, label: 'For you' },
                  { id: 'trending' as const, label: 'Trending' },
                  { id: 'saved' as const, label: 'Saved' },
                  { id: 'original' as const, label: 'Original audio' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setAudioTab(tab.id)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                      audioTab === tab.id
                        ? 'bg-white text-[#09090B]'
                        : 'bg-[#2A2C32] text-neutral-200 hover:bg-[#35373F]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Audio error feedback inside sheet */}
              {audioError && (
                <div className="mx-4 mb-2 px-3 py-2 rounded-xl bg-red-500/15 border border-red-400/40 text-[11px] text-red-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                  <span className="flex-1">{audioError}</span>
                  <button type="button" onClick={() => setAudioError('')} aria-label="Dismiss audio error">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Track List */}
              <div className="flex-1 overflow-y-auto px-4 divide-y divide-white/5">
                {filteredTracks.length === 0 ? (
                  <p className="py-12 text-center text-xs text-neutral-400">
                    {audioTab === 'saved'
                      ? 'No saved audio tracks yet. Tap the bookmark icon on any track.'
                      : 'No matching audio tracks.'}
                  </p>
                ) : (
                  filteredTracks.map((track) => {
                    const isSaved = savedAudioIds.has(track.id);
                    const isSelected = selectedAudio.startsWith(track.title);
                    const isPlaying = playingTrackId === track.id;
                    const isBuiltIn = STARKAR_AUDIO_CATALOG.some((c) => c.id === track.id);
                    const hasValidUrl = isValidRemoteAudioUrl(track.audioUrl);
                    return (
                      <div key={track.id} className="py-3 flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleSelectTrack(track)}
                          className="flex items-center gap-3 flex-1 min-w-0 text-left"
                        >
                          <div
                            className={`relative w-12 h-12 rounded-lg bg-gradient-to-br ${track.coverGradient} flex items-center justify-center shrink-0`}
                          >
                            {isPlaying ? (
                              <Pause className="w-5 h-5 text-white fill-white drop-shadow" />
                            ) : isSelected ? (
                              <Check className="w-5 h-5 text-white drop-shadow" />
                            ) : (
                              <Play className="w-4 h-4 text-white/90 fill-white/80 ml-0.5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className={`text-sm font-semibold truncate ${isSelected ? 'text-[#E7C97A]' : 'text-white'}`}>
                              {track.title}
                            </p>
                            <p className="text-xs text-neutral-400 truncate flex items-center gap-1 mt-0.5 tabular-nums">
                              {track.trending && <TrendingUp className="w-3 h-3 text-neutral-300 shrink-0" />}
                              <span>
                                {track.artist} · {track.duration}
                              </span>
                              {isPlaying && <span className="text-[#E7C97A] ml-1">Playing</span>}
                            </p>
                            {!isBuiltIn && !hasValidUrl && (
                              <p className="text-[10px] text-amber-400 mt-0.5 inline-flex items-center gap-1">
                                <AlertCircle className="w-3 h-3 shrink-0" />
                                No MP3 URL saved — preview tone only
                              </p>
                            )}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleSaveAudio(track.id)}
                          aria-label={isSaved ? 'Remove saved audio' : 'Save audio'}
                          className="p-2 rounded-lg hover:bg-white/10"
                        >
                          <Bookmark
                            className={`w-5 h-5 ${isSaved ? 'text-[#E7C97A] fill-[#E7C97A]' : 'text-neutral-300'}`}
                          />
                        </button>
                      </div>
                    );
                  })
                )}

                {/* Custom original audio credit */}
                <div className="py-4 space-y-2">
                  <p className="text-[11px] text-neutral-400">
                    Or enter your own original audio title (STARKAR royalty-free catalog shown above):
                  </p>
                  <div className="flex gap-2">
                    <input
                      value={customAudioInput}
                      onChange={(e) => setCustomAudioInput(e.target.value)}
                      placeholder="e.g. Original audio — My Voiceover"
                      className="flex-1 px-3 py-2 rounded-lg bg-[#2A2C32] text-xs text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!customAudioInput.trim()) return;
                        setSelectedAudio(customAudioInput.trim());
                        setSelectedAudioTrackObj(null);
                        setCustomAudioInput('');
                        setShowAudioSheet(false);
                      }}
                      className="px-3.5 py-2 rounded-lg bg-[#C9A24B] text-[#09090B] text-xs font-semibold"
                    >
                      Use
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════ */}
        {/* DRAFTS SHEET (Real Firestore drafts)                */}
        {/* ═══════════════════════════════════════════════════ */}
        {showDraftsSheet && (
          <div className="absolute inset-0 z-50 bg-black/70 flex items-end">
            <div className="w-full max-h-[75%] rounded-t-3xl bg-[#16171B] text-white p-5 space-y-4 overflow-y-auto border-t border-white/10">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">Saved Reel Drafts ({drafts.length})</h3>
                <button type="button" onClick={() => setShowDraftsSheet(false)} className="p-1.5 rounded-full hover:bg-white/10">
                  <X className="w-5 h-5" />
                </button>
              </div>
              {drafts.length === 0 ? (
                <p className="py-10 text-center text-xs text-neutral-400">
                  No drafts saved yet. Choose any frame and tap “Save draft”.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  {drafts.map((d) => (
                    <div key={d.id} className="rounded-xl overflow-hidden bg-[#22232A] border border-white/10">
                      <button type="button" onClick={() => handleLoadDraft(d)} className="w-full text-left">
                        <div className="aspect-[3/4] relative">
                          <img
                            src={d.coverUrl || d.mediaUrl}
                            alt="Draft cover"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <p className="p-2.5 text-xs truncate">{d.caption || 'Untitled draft'}</p>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDraft(d.id)}
                        className="w-full py-2 text-[11px] text-red-400 border-t border-white/10 flex items-center justify-center gap-1 hover:bg-red-500/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════ */}
        {/* TEMPLATES SHEET                                     */}
        {/* ═══════════════════════════════════════════════════ */}
        {showTemplatesSheet && (
          <div className="absolute inset-0 z-50 bg-black/70 flex items-end">
            <div className="w-full max-h-[70%] rounded-t-3xl bg-[#16171B] text-white p-5 space-y-4 overflow-y-auto border-t border-white/10">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">Reel Templates</h3>
                <button type="button" onClick={() => setShowTemplatesSheet(false)} className="p-1.5 rounded-full hover:bg-white/10">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { title: 'Obsidian Lookbook', url: ASSETS.editorialFashion, audio: 'Royal Runway Theme · Dev Orchestral', caption: 'Quiet luxury, timeless silhouette. #STARKAR #Style' },
                  { title: 'Nightlife Cinema', url: ASSETS.reelNightlife, audio: 'Obsidian Pulse · STARKAR Sound Lab', caption: 'After-hours energy in the city. #Nocturne #Reels' },
                  { title: 'Architectural Calm', url: ASSETS.editorialArch, audio: 'Marble Echo (Ambient) · Original audio · STARKAR', caption: 'Form, shadow, and stillness. #Design #Minimal' },
                  { title: 'Golden Hour Diary', url: ASSETS.welcomeHero, audio: 'Golden Hour Drive · Kaya Acoustic', caption: 'Chasing warm light before dusk. #GoldenHour #India' },
                ].map((tpl) => (
                  <button
                    key={tpl.title}
                    type="button"
                    onClick={() => {
                      setMode('reel');
                      setMediaUrls([tpl.url]);
                      setCoverUrl(tpl.url);
                      setSelectedAudio(tpl.audio);
                      setCaption(tpl.caption);
                      setShowTemplatesSheet(false);
                      setStep('details');
                    }}
                    className="rounded-xl overflow-hidden bg-[#22232A] border border-white/10 text-left hover:border-[#C9A24B]"
                  >
                    <div className="aspect-[3/4]">
                      <img src={tpl.url} alt={tpl.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    </div>
                    <p className="p-2.5 text-xs font-semibold">{tpl.title}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
