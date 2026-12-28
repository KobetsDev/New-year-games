import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX, RotateCcw } from "lucide-react";

const supported = !!window.speechSynthesis && !!window.SpeechSynthesisUtterance;
const unavailable =
  "Русский голос недоступен. Установите его в настройках устройства или включите озвучку на другом экране.";

export function Narrator({
  recording,
  question,
  beat,
  round,
}: {
  recording?: string;
  question?: string;
  beat: number;
  round: string;
}) {
  const player = useRef<HTMLAudioElement>(null);
  const [enabled, toggle] = useState(false);
  const [repeat, again] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    setError("");
    const text = beat ? "Бам!" : question;
    if (!enabled || !text) return;
    let active = true;
    let stopSpeech: (() => void) | undefined;
    const audio = player.current;
    const source = beat ? "/audio/questions/bam.mp3" : recording;
    if (source && audio) {
      audio.src = source;
      audio.play().catch((err) => {
        if (!active) return;
        if (err.name === "NotAllowedError")
          setError("Нажмите «Повторить вопрос», чтобы разрешить звук.");
        else speak();
      });
      return () => {
        active = false;
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
        stopSpeech?.();
      };
    }
    speak();
    return () => {
      active = false;
      stopSpeech?.();
    };

    function speak() {
      if (!supported || !text) {
        setError(unavailable);
        return;
      }
      const synth = window.speechSynthesis;
      const line = new SpeechSynthesisUtterance(text);
      line.lang = "ru-RU";
      let started = false;
      function read(wait: boolean) {
        if (!active || started) return;
        const voices = synth.getVoices();
        if (wait && !voices.length) return;
        const russian = voices.filter((v) => /^ru([-_]|$)/i.test(v.lang));
        const voice = russian.find((v) => v.localService) ?? russian[0];
        if (voice) line.voice = voice;
        else if (voices.length) {
          setError(unavailable);
          return;
        }
        started = true;
        setError("");
        line.onerror = (event) => {
          if (active && !["canceled", "interrupted"].includes(event.error))
            setError(
              event.error === "language-unavailable" ||
                event.error === "voice-unavailable"
                ? unavailable
                : "Не удалось озвучить вопрос. Нажмите «Повторить вопрос».",
            );
        };
        synth.speak(line);
      }
      const loaded = () => read(true);
      synth.addEventListener("voiceschanged", loaded);
      loaded();
      // Some browsers can speak by language even when no voice list is exposed.
      const fallback = setTimeout(() => read(false), 700);
      stopSpeech = () => {
        clearTimeout(fallback);
        synth.removeEventListener("voiceschanged", loaded);
        line.onerror = null;
        if (started) synth.cancel();
      };
    }
  }, [question, recording, round, enabled, repeat, beat]);

  return (
    <div className="narration">
      <audio ref={player} />
      <button
        className="link"
        aria-pressed={enabled}
        onClick={() => {
          // Unlock the same media element on TVs and Safari during a user gesture.
          if (!enabled && player.current) {
            player.current.src = "/audio/silence.mp3";
            void player.current.play().catch(() => {});
          }
          toggle(!enabled);
        }}
      >
        {enabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
        {enabled ? "Выключить озвучку" : "Включить озвучку"}
      </button>
      {enabled && question && (
        <button className="link" onClick={() => again((n) => n + 1)}>
          <RotateCcw size={16} />
          Повторить вопрос
        </button>
      )}
      {error && <small role="status">{error}</small>}
    </div>
  );
}
