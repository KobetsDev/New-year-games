import { useEffect, useState } from "react";
import { Volume2, VolumeX, RotateCcw } from "lucide-react";

const supported = !!window.speechSynthesis && !!window.SpeechSynthesisUtterance;
const unavailable =
  "Русский голос недоступен. Установите его в настройках устройства или включите озвучку на другом экране.";

export function Narrator({
  question,
  beat,
  round,
}: {
  question?: string;
  beat: number;
  round: string;
}) {
  const [enabled, toggle] = useState(false);
  const [repeat, again] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    setError("");
    const text = beat ? "Бам!" : question;
    if (!supported || !enabled || !text) return;
    const synth = window.speechSynthesis;
    const line = new SpeechSynthesisUtterance(text);
    line.lang = "ru-RU";
    let started = false;
    let active = true;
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
    return () => {
      active = false;
      clearTimeout(fallback);
      synth.removeEventListener("voiceschanged", loaded);
      line.onerror = null;
      if (started) synth.cancel();
    };
  }, [question, round, enabled, repeat, beat]);

  if (!supported)
    return (
      <small>
        В этом браузере нет синтеза речи. Включите озвучку на другом устройстве.
      </small>
    );
  return (
    <div className="narration">
      <button
        className="link"
        aria-pressed={enabled}
        onClick={() => toggle(!enabled)}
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
