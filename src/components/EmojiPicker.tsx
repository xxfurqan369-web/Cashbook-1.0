import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock, Search, Smile, X } from 'lucide-react';

interface EmojiEntry {
  char: string;
  keywords: string;
}

interface EmojiCategory {
  id: string;
  icon: string;
  label: string;
  items: EmojiEntry[];
}

const RECENT_KEY = 'cashbook_recent_emojis_v1';
const MAX_RECENT = 24;

const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'smileys',
    icon: '😀',
    label: 'Smileys',
    items: [
      { char: '😀', keywords: 'grin happy smile' },
      { char: '😃', keywords: 'smile joy happy' },
      { char: '😄', keywords: 'laugh happy grin' },
      { char: '😁', keywords: 'beam smile happy' },
      { char: '😆', keywords: 'laugh haha xd' },
      { char: '😅', keywords: 'sweat laugh nervous' },
      { char: '🤣', keywords: 'rofl laugh cry funny' },
      { char: '😂', keywords: 'joy lol cry laugh' },
      { char: '🙂', keywords: 'smile slight nice' },
      { char: '😉', keywords: 'wink flirt' },
      { char: '😊', keywords: 'blush smile warm' },
      { char: '😇', keywords: 'angel innocent' },
      { char: '🥰', keywords: 'love hearts smiling' },
      { char: '😍', keywords: 'heart eyes love' },
      { char: '🤩', keywords: 'star eyes excited wow' },
      { char: '😘', keywords: 'kiss love heart' },
      { char: '😗', keywords: 'kiss' },
      { char: '😋', keywords: 'yum delicious tongue' },
      { char: '😜', keywords: 'wink tongue playful' },
      { char: '🤪', keywords: 'crazy goofy' },
      { char: '😎', keywords: 'cool sunglasses' },
      { char: '🤓', keywords: 'nerd glasses smart' },
      { char: '🥳', keywords: 'party celebrate birthday' },
      { char: '😏', keywords: 'smirk confident' },
      { char: '😌', keywords: 'relieved calm peaceful' },
      { char: '🤔', keywords: 'thinking hmm' },
      { char: '🤗', keywords: 'hug warm' },
      { char: '🤫', keywords: 'shh quiet secret' },
      { char: '😴', keywords: 'sleep tired zzz' },
      { char: '😮', keywords: 'wow surprised' },
      { char: '😲', keywords: 'shocked amazed' },
      { char: '😳', keywords: 'flushed embarrassed' },
      { char: '🥺', keywords: 'pleading cute please' },
      { char: '😢', keywords: 'sad cry tear' },
      { char: '😭', keywords: 'sob cry loud' },
      { char: '😤', keywords: 'proud huff' },
      { char: '😠', keywords: 'angry mad' },
      { char: '🤯', keywords: 'mind blown shocked' },
      { char: '🙏', keywords: 'thanks pray please dua' },
      { char: '🫠', keywords: 'melting shy' },
    ],
  },
  {
    id: 'hearts',
    icon: '❤️',
    label: 'Hearts',
    items: [
      { char: '❤️', keywords: 'red heart love' },
      { char: '🩷', keywords: 'pink heart love' },
      { char: '🧡', keywords: 'orange heart' },
      { char: '💛', keywords: 'yellow heart' },
      { char: '💚', keywords: 'green heart pakistan' },
      { char: '🩵', keywords: 'light blue ice heart glacier' },
      { char: '💙', keywords: 'blue heart' },
      { char: '💜', keywords: 'purple heart' },
      { char: '🤍', keywords: 'white heart pure' },
      { char: '🖤', keywords: 'black heart' },
      { char: '💖', keywords: 'sparkling heart' },
      { char: '💗', keywords: 'growing heart' },
      { char: '💓', keywords: 'heartbeat' },
      { char: '💕', keywords: 'two hearts' },
      { char: '💞', keywords: 'revolving hearts' },
      { char: '💘', keywords: 'arrow heart cupid' },
      { char: '🫶', keywords: 'heart hands love' },
      { char: '💔', keywords: 'broken heart sad' },
      { char: '❤️‍🔥', keywords: 'heart fire passion' },
      { char: '💋', keywords: 'kiss mark' },
      { char: '💯', keywords: '100 hundred perfect' },
      { char: '✨', keywords: 'sparkles shine magic' },
      { char: '⭐', keywords: 'star' },
      { char: '🌟', keywords: 'glowing star' },
    ],
  },
  {
    id: 'hands',
    icon: '👍',
    label: 'Hands',
    items: [
      { char: '👍', keywords: 'thumbs up ok yes like' },
      { char: '👎', keywords: 'thumbs down no dislike' },
      { char: '👏', keywords: 'clap applause bravo' },
      { char: '🙌', keywords: 'hands up praise yay' },
      { char: '🤝', keywords: 'handshake deal agree' },
      { char: '🤞', keywords: 'fingers crossed luck' },
      { char: '✌️', keywords: 'peace victory' },
      { char: '🤟', keywords: 'love you hand' },
      { char: '👌', keywords: 'ok perfect nice' },
      { char: '🤌', keywords: 'pinched chef kiss' },
      { char: '💪', keywords: 'strong muscle flex' },
      { char: '🫡', keywords: 'salute respect' },
      { char: '👋', keywords: 'wave hello hi bye' },
      { char: '🤙', keywords: 'call me shaka' },
      { char: '👆', keywords: 'point up' },
      { char: '👇', keywords: 'point down' },
      { char: '👉', keywords: 'point right' },
      { char: '👈', keywords: 'point left' },
      { char: '🤲', keywords: 'palms up dua pray' },
      { char: '🥹', keywords: 'holding back tears touched' },
    ],
  },
  {
    id: 'celebration',
    icon: '🎉',
    label: 'Celebration',
    items: [
      { char: '🎉', keywords: 'party popper congrats' },
      { char: '🎊', keywords: 'confetti celebration' },
      { char: '🎁', keywords: 'gift prize present' },
      { char: '🏆', keywords: 'trophy winner prize cup' },
      { char: '🥇', keywords: 'gold medal first win' },
      { char: '👑', keywords: 'crown king queen vip' },
      { char: '💎', keywords: 'diamond gem premium' },
      { char: '🔥', keywords: 'fire hot lit trending' },
      { char: '🚀', keywords: 'rocket launch fast' },
      { char: '💸', keywords: 'money cash wings' },
      { char: '💰', keywords: 'money bag cash' },
      { char: '🪙', keywords: 'coin gold' },
      { char: '📸', keywords: 'camera photo flash' },
      { char: '🎬', keywords: 'clapperboard reel video movie' },
      { char: '🎵', keywords: 'music note song' },
      { char: '🎶', keywords: 'music notes' },
      { char: '🎈', keywords: 'balloon party' },
      { char: '🥂', keywords: 'toast cheer' },
      { char: '📢', keywords: 'megaphone announce' },
      { char: '⚡', keywords: 'lightning fast bolt' },
    ],
  },
  {
    id: 'nature',
    icon: '🌸',
    label: 'Nature',
    items: [
      { char: '🌸', keywords: 'cherry blossom flower pink' },
      { char: '🌹', keywords: 'rose flower love' },
      { char: '🌻', keywords: 'sunflower' },
      { char: '🌿', keywords: 'herb leaf mint green' },
      { char: '🍀', keywords: 'clover luck' },
      { char: '❄️', keywords: 'snowflake ice glacier' },
      { char: '🌈', keywords: 'rainbow colors' },
      { char: '☀️', keywords: 'sun sunny bright' },
      { char: '🌙', keywords: 'crescent moon night eid ramadan' },
      { char: '🌊', keywords: 'wave ocean water' },
      { char: '⛰️', keywords: 'mountain peak' },
      { char: '🕊️', keywords: 'dove peace' },
      { char: '🦋', keywords: 'butterfly' },
      { char: '🐾', keywords: 'paw pet' },
      { char: '🌴', keywords: 'palm tree' },
      { char: '🍂', keywords: 'autumn leaf' },
    ],
  },
  {
    id: 'food',
    icon: '☕',
    label: 'Food',
    items: [
      { char: '☕', keywords: 'coffee chai tea morning' },
      { char: '🍵', keywords: 'tea green matcha' },
      { char: '🍕', keywords: 'pizza food' },
      { char: '🍔', keywords: 'burger' },
      { char: '🍟', keywords: 'fries' },
      { char: '🍗', keywords: 'chicken' },
      { char: '🍚', keywords: 'rice biryani' },
      { char: '🍰', keywords: 'cake sweet dessert' },
      { char: '🎂', keywords: 'birthday cake' },
      { char: '🍫', keywords: 'chocolate sweet' },
      { char: '🍦', keywords: 'ice cream' },
      { char: '🍓', keywords: 'strawberry fruit' },
      { char: '🥭', keywords: 'mango fruit pakistan' },
      { char: '🍇', keywords: 'grapes' },
      { char: '🍉', keywords: 'watermelon' },
      { char: '🥤', keywords: 'drink soda juice' },
    ],
  },
  {
    id: 'flags',
    icon: '🇵🇰',
    label: 'Places & More',
    items: [
      { char: '🇵🇰', keywords: 'pakistan flag' },
      { char: '✅', keywords: 'check verified yes' },
      { char: '🟢', keywords: 'green circle' },
      { char: '📍', keywords: 'pin location map' },
      { char: '🏠', keywords: 'home house' },
      { char: '📱', keywords: 'phone mobile iphone' },
      { char: '💻', keywords: 'laptop computer' },
      { char: '🚗', keywords: 'car vehicle' },
      { char: '🏍️', keywords: 'bike motorcycle' },
      { char: '⚽', keywords: 'football soccer ball' },
      { char: '🏏', keywords: 'cricket bat ball pakistan' },
      { char: '🕋', keywords: 'kaaba makkah islam' },
      { char: '🕌', keywords: 'mosque eid jumma islam' },
      { char: '💬', keywords: 'speech bubble message chat' },
      { char: '🛒', keywords: 'shopping cart market' },
      { char: '🏷️', keywords: 'tag price sale' },
    ],
  },
];

const ALL_EMOJIS: EmojiEntry[] = EMOJI_CATEGORIES.flatMap((c) => c.items);

function loadRecent(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    if (!raw) return ['❤️', '😂', '👍', '🔥', '🙏', '✨', '🎉', '😍'];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string').slice(0, MAX_RECENT);
    }
  } catch {
    // ignore storage errors
  }
  return ['❤️', '😂', '👍', '🔥', '🙏', '✨', '🎉', '😍'];
}

function saveRecent(list: string[]) {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
  } catch {
    // ignore storage errors
  }
}

interface EmojiPickerButtonProps {
  onSelect: (emoji: string) => void;
  buttonClassName?: string;
  align?: 'left' | 'right';
  direction?: 'up' | 'down';
  size?: 'sm' | 'md';
  label?: string;
}

/**
 * Apple Liquid Glass emoji trigger + portal-rendered searchable picker with Recent history.
 * Rendering via portal ensures the picker is never clipped by overflow-hidden cards or backdrop-blur stacking contexts.
 */
export function EmojiPickerButton({
  onSelect,
  buttonClassName = '',
  align = 'left',
  direction = 'up',
  size = 'md',
  label,
}: EmojiPickerButtonProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<string>('recent');
  const [search, setSearch] = useState('');
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 100,
    left: 16,
    width: 312,
  });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = useCallback(() => {
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pickerW = Math.min(316, vw - 16);
    const pickerH = 316;

    let left = align === 'right' ? rect.right - pickerW : rect.left;
    left = Math.max(8, Math.min(left, vw - pickerW - 8));

    let top = direction === 'up' ? rect.top - pickerH - 8 : rect.bottom + 8;
    // Smart flip if out of bounds vertically
    if (direction === 'down' && top + pickerH > vh - 12 && rect.top > pickerH + 16) {
      top = rect.top - pickerH - 8;
    } else if (direction === 'up' && top < 12 && vh - rect.bottom > pickerH + 16) {
      top = rect.bottom + 8;
    }
    top = Math.max(12, Math.min(top, vh - pickerH - 12));

    setCoords({ top, left, width: pickerW });
  }, [align, direction]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScrollOrResize = () => updatePosition();

    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onEsc);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onEsc);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open, updatePosition]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return ALL_EMOJIS.filter(
        (item) => item.keywords.includes(q) || item.char === q
      ).map((item) => item.char);
    }
    if (tab === 'recent') return recent;
    return EMOJI_CATEGORIES.find((c) => c.id === tab)?.items.map((i) => i.char) || [];
  }, [search, tab, recent]);

  const handlePick = (emoji: string) => {
    onSelect(emoji);
    setRecent((prev) => {
      const next = [emoji, ...prev.filter((e) => e !== emoji)].slice(0, MAX_RECENT);
      saveRecent(next);
      return next;
    });
  };

  return (
    <div className="relative inline-flex shrink-0">
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((p) => !p);
        }}
        aria-label="Add emoji"
        aria-expanded={open}
        title="Add emoji"
        className={
          buttonClassName ||
          `inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
            size === 'sm'
              ? 'w-9 h-9 rounded-full hover:bg-[#F1F3F6] dark:hover:bg-white/10 text-[#C98622]'
              : 'min-h-[40px] px-3 py-2 rounded-xl hover:bg-[#F1F3F6] dark:hover:bg-white/10 text-[#424B5A] dark:text-[#CBD5E1] text-xs font-semibold'
          }`
        }
      >
        <Smile className={size === 'sm' ? 'w-5 h-5 text-[#D4922A]' : 'w-[18px] h-[18px] text-[#D4922A]'} strokeWidth={2.1} />
        {label && <span className="hidden sm:inline">{label}</span>}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Emoji picker"
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              zIndex: 9999,
            }}
            className="cb-popover cb-modal-in rounded-2xl p-2.5 text-[#111318] dark:text-[#F4F6F9]"
          >
            {/* Search Bar */}
            <div className="flex items-center gap-1.5 mb-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[#828B99] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search emojis..."
                  autoFocus
                  className="w-full h-9 rounded-xl bg-[#F2F4F7] dark:bg-white/10 pl-8 pr-2.5 text-xs text-[#111318] dark:text-[#F4F6F9] placeholder:text-[#828B99] focus:outline-none focus:ring-2 focus:ring-[#0E8FA8]/30"
                />
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close emoji picker"
                className="w-8 h-8 rounded-full hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center text-[#5E6673] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Category Strip */}
            {!search.trim() && (
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-2 mb-1 border-b border-[#E5E8EE] dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setTab('recent')}
                  aria-label="Recently used emojis"
                  title="Recent"
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                    tab === 'recent'
                      ? 'bg-[#EEF6FA] dark:bg-white/15 text-[#0E8FA8]'
                      : 'text-[#5E6673] hover:bg-[#F2F4F7] dark:hover:bg-white/10'
                  }`}
                >
                  <Clock className="w-4 h-4" />
                </button>
                {EMOJI_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setTab(cat.id)}
                    title={cat.label}
                    aria-label={cat.label}
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 text-base font-emoji cursor-pointer transition-all ${
                      tab === cat.id
                        ? 'bg-[#EEF6FA] dark:bg-white/15 scale-105'
                        : 'opacity-75 hover:opacity-100 hover:bg-[#F2F4F7] dark:hover:bg-white/10'
                    }`}
                  >
                    {cat.icon}
                  </button>
                ))}
              </div>
            )}

            {/* Emoji Grid */}
            <div className="max-h-52 overflow-y-auto grid grid-cols-7 gap-0.5 pt-1">
              {filteredItems.length === 0 ? (
                <p className="col-span-7 py-6 text-center text-xs text-[#828B99]">
                  No matching emojis found.
                </p>
              ) : (
                filteredItems.map((char, idx) => (
                  <button
                    key={`${char}-${idx}`}
                    type="button"
                    onClick={() => handlePick(char)}
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-[22px] leading-none font-emoji hover:bg-[#EEF6FA] dark:hover:bg-white/12 hover:scale-110 active:scale-95 transition-transform cursor-pointer"
                  >
                    {char}
                  </button>
                ))
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
