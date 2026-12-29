/**
 * Localized copy for the embeddable web widget, its editor buttons and the
 * preview access screen. Kept in its own module so every supported locale has
 * the badge text and the surrounding widget UI translated.
 */
import type { Locale } from "./types";

export type WidgetCopy = {
  /** Badge shown on every embedded widget and preview. */
  badge: string;
  embed: string;
  open: string;
  copied: string;
  copyFailed: string;
  restart: string;
  placeholder: string;
  send: string;
  /** Page heading of the preview, with the bot name in quotes when it is set. */
  previewTitle: (name: string) => string;
  noAccessTitle: string;
  noAccessBody: string;
  backHome: string;
  loading: string;
  notFoundTitle: string;
};

const EN: WidgetCopy = {
  badge: "Made with AnyConstructor",
  embed: "Embed",
  open: "Open",
  copied: "Embed HTML copied",
  copyFailed: "Could not copy the embed HTML",
  restart: "Restart chat",
  placeholder: "Type a message…",
  send: "Send",
  previewTitle: titled("Bot preview"),
  noAccessTitle: "You do not have access",
  noAccessBody: "This page is available only to the project owner and co-authors.",
  backHome: "Go home",
  loading: "Loading…",
  notFoundTitle: "Bot not found",
};

const RU: WidgetCopy = {
  badge: "Сделано на AnyConstructor",
  embed: "Встроить",
  open: "Открыть",
  copied: "HTML-код для встраивания скопирован",
  copyFailed: "Не удалось скопировать HTML-код",
  restart: "Начать заново",
  placeholder: "Введите сообщение…",
  send: "Отправить",
  previewTitle: titled("Предпросмотр бота"),
  noAccessTitle: "У вас нет доступа",
  noAccessBody: "Эта страница доступна только владельцу и соавторам проекта.",
  backHome: "На главную",
  loading: "Загрузка…",
  notFoundTitle: "Бот не найден",
};

const DE: WidgetCopy = {
  badge: "Erstellt mit AnyConstructor",
  embed: "Einbetten",
  open: "Öffnen",
  copied: "Einbettungscode kopiert",
  copyFailed: "Einbettungscode konnte nicht kopiert werden",
  restart: "Chat neu starten",
  placeholder: "Nachricht eingeben…",
  send: "Senden",
  previewTitle: titled("Bot-Vorschau"),
  noAccessTitle: "Sie haben keinen Zugriff",
  noAccessBody: "Diese Seite ist nur für den Projektinhaber und Mitautoren verfügbar.",
  backHome: "Zur Startseite",
  loading: "Wird geladen…",
  notFoundTitle: "Bot nicht gefunden",
};

const ES: WidgetCopy = {
  badge: "Creado con AnyConstructor",
  embed: "Insertar",
  open: "Abrir",
  copied: "Código de inserción copiado",
  copyFailed: "No se pudo copiar el código de inserción",
  restart: "Reiniciar chat",
  placeholder: "Escribe un mensaje…",
  send: "Enviar",
  previewTitle: titled("Vista previa del bot"),
  noAccessTitle: "No tienes acceso",
  noAccessBody:
    "Esta página solo está disponible para el propietario del proyecto y sus colaboradores.",
  backHome: "Ir al inicio",
  loading: "Cargando…",
  notFoundTitle: "Bot no encontrado",
};

const UK: WidgetCopy = {
  badge: "Створено на AnyConstructor",
  embed: "Вбудувати",
  open: "Відкрити",
  copied: "HTML-код для вбудовування скопійовано",
  copyFailed: "Не вдалося скопіювати HTML-код",
  restart: "Почати заново",
  placeholder: "Введіть повідомлення…",
  send: "Надіслати",
  previewTitle: titled("Попередній перегляд бота"),
  noAccessTitle: "У вас немає доступу",
  noAccessBody: "Ця сторінка доступна лише власнику та співавторам проєкту.",
  backHome: "На головну",
  loading: "Завантаження…",
  notFoundTitle: "Бота не знайдено",
};

const BE: WidgetCopy = {
  badge: "Створана на AnyConstructor",
  embed: "Убудаваць",
  open: "Адкрыць",
  copied: "HTML-код для ўбудоўкі скапіяваны",
  copyFailed: "Не ўдалося скапіяваць HTML-код",
  restart: "Пачаць спачатку",
  placeholder: "Увядзіце паведамленне…",
  send: "Адправіць",
  previewTitle: titled("Перадпрагляд бота"),
  noAccessTitle: "У вас няма доступу",
  noAccessBody: "Гэтая старонка даступная толькі ўладальніку і сааўтарам праекта.",
  backHome: "На галоўную",
  loading: "Загрузка…",
  notFoundTitle: "Бот не знойдзены",
};

const FR: WidgetCopy = {
  badge: "Créé avec AnyConstructor",
  embed: "Intégrer",
  open: "Ouvrir",
  copied: "Code d'intégration copié",
  copyFailed: "Impossible de copier le code d'intégration",
  restart: "Redémarrer le chat",
  placeholder: "Saisissez un message…",
  send: "Envoyer",
  previewTitle: titled("Aperçu du bot"),
  noAccessTitle: "Vous n'avez pas accès",
  noAccessBody: "Cette page est réservée au propriétaire du projet et à ses coauteurs.",
  backHome: "Retour à l'accueil",
  loading: "Chargement…",
  notFoundTitle: "Bot introuvable",
};

const IT: WidgetCopy = {
  badge: "Creato con AnyConstructor",
  embed: "Incorporare",
  open: "Aprire",
  copied: "Codice di incorporamento copiato",
  copyFailed: "Impossibile copiare il codice di incorporamento",
  restart: "Riavvia chat",
  placeholder: "Scrivi un messaggio…",
  send: "Invia",
  previewTitle: titled("Anteprima del bot"),
  noAccessTitle: "Non hai accesso",
  noAccessBody: "Questa pagina è disponibile solo per il proprietario del progetto e i coautori.",
  backHome: "Torna alla home",
  loading: "Caricamento…",
  notFoundTitle: "Bot non trovato",
};

const ZH: WidgetCopy = {
  badge: "使用 AnyConstructor 创建",
  embed: "嵌入",
  open: "打开",
  copied: "嵌入代码已复制",
  copyFailed: "无法复制嵌入代码",
  restart: "重新开始聊天",
  placeholder: "输入消息…",
  send: "发送",
  previewTitle: titled("机器人预览"),
  noAccessTitle: "您没有访问权限",
  noAccessBody: "此页面仅对项目所有者和协作者开放。",
  backHome: "返回首页",
  loading: "加载中…",
  notFoundTitle: "未找到机器人",
};

const JA: WidgetCopy = {
  badge: "AnyConstructor で作成",
  embed: "埋め込む",
  open: "開く",
  copied: "埋め込みコードをコピーしました",
  copyFailed: "埋め込みコードをコピーできませんでした",
  restart: "チャットを再開",
  placeholder: "メッセージを入力…",
  send: "送信",
  previewTitle: titled("ボットのプレビュー"),
  noAccessTitle: "アクセス権がありません",
  noAccessBody: "このページはプロジェクトの所有者と共同編集者のみが利用できます。",
  backHome: "ホームへ戻る",
  loading: "読み込み中…",
  notFoundTitle: "ボットが見つかりません",
};

const KO: WidgetCopy = {
  badge: "AnyConstructor로 제작",
  embed: "임베드",
  open: "열기",
  copied: "임베드 코드가 복사되었습니다",
  copyFailed: "임베드 코드를 복사하지 못했습니다",
  restart: "채팅 다시 시작",
  placeholder: "메시지를 입력하세요…",
  send: "보내기",
  previewTitle: titled("봇 미리보기"),
  noAccessTitle: "접근 권한이 없습니다",
  noAccessBody: "이 페이지는 프로젝트 소유자와 공동 작성자만 이용할 수 있습니다.",
  backHome: "홈으로",
  loading: "불러오는 중…",
  notFoundTitle: "봇을 찾을 수 없습니다",
};

const PT: WidgetCopy = {
  badge: "Feito com AnyConstructor",
  embed: "Incorporar",
  open: "Abrir",
  copied: "Código de incorporação copiado",
  copyFailed: "Não foi possível copiar o código de incorporação",
  restart: "Reiniciar conversa",
  placeholder: "Digite uma mensagem…",
  send: "Enviar",
  previewTitle: titled("Pré-visualização do bot"),
  noAccessTitle: "Você não tem acesso",
  noAccessBody: "Esta página está disponível apenas para o proprietário do projeto e coautores.",
  backHome: "Ir para o início",
  loading: "Carregando…",
  notFoundTitle: "Bot não encontrado",
};

const HI: WidgetCopy = {
  badge: "AnyConstructor के साथ बनाया गया",
  embed: "एम्बेड करें",
  open: "खोलें",
  copied: "एम्बेड कोड कॉपी हो गया",
  copyFailed: "एम्बेड कोड कॉपी नहीं हो सका",
  restart: "चैट फिर से शुरू करें",
  placeholder: "संदेश लिखें…",
  send: "भेजें",
  previewTitle: titled("बॉट का पूर्वावलोकन"),
  noAccessTitle: "आपके पास पहुँच नहीं है",
  noAccessBody: "यह पृष्ठ केवल प्रोजेक्ट के मालिक और सह-लेखकों के लिए उपलब्ध है।",
  backHome: "होम पर जाएँ",
  loading: "लोड हो रहा है…",
  notFoundTitle: "बॉट नहीं मिला",
};

const TR: WidgetCopy = {
  badge: "AnyConstructor ile oluşturuldu",
  embed: "Göm",
  open: "Aç",
  copied: "Gömme kodu kopyalandı",
  copyFailed: "Gömme kodu kopyalanamadı",
  restart: "Sohbeti yeniden başlat",
  placeholder: "Bir mesaj yazın…",
  send: "Gönder",
  previewTitle: titled("Bot önizlemesi"),
  noAccessTitle: "Erişiminiz yok",
  noAccessBody: "Bu sayfa yalnızca proje sahibi ve ortak yazarlar için kullanılabilir.",
  backHome: "Ana sayfaya dön",
  loading: "Yükleniyor…",
  notFoundTitle: "Bot bulunamadı",
};

const PL: WidgetCopy = {
  badge: "Utworzono w AnyConstructor",
  embed: "Osadź",
  open: "Otwórz",
  copied: "Kod do osadzenia skopiowany",
  copyFailed: "Nie udało się skopiować kodu do osadzenia",
  restart: "Uruchom czat ponownie",
  placeholder: "Wpisz wiadomość…",
  send: "Wyślij",
  previewTitle: titled("Podgląd bota"),
  noAccessTitle: "Brak dostępu",
  noAccessBody: "Ta strona jest dostępna tylko dla właściciela projektu i współautorów.",
  backHome: "Wróć na stronę główną",
  loading: "Ładowanie…",
  notFoundTitle: "Nie znaleziono bota",
};

const COPIES: Record<Locale, WidgetCopy> = {
  ru: RU,
  en: EN,
  de: DE,
  es: ES,
  uk: UK,
  be: BE,
  fr: FR,
  it: IT,
  zh: ZH,
  ja: JA,
  ko: KO,
  pt: PT,
  hi: HI,
  tr: TR,
  pl: PL,
};

const SUPPORTED = new Set<string>(Object.keys(COPIES));

export function widgetCopy(locale: Locale | string | null | undefined): WidgetCopy {
  return typeof locale === "string" && Object.hasOwn(COPIES, locale)
    ? COPIES[locale as Locale]
    : EN;
}

/** Prefixes the localized preview heading with the bot name; an empty name keeps the plain heading. */
function titled(base: string): (name: string) => string {
  return (name) => {
    const trimmed = name.trim();
    return trimmed ? `${base} «${trimmed}»` : base;
  };
}

/** Accepts a supported locale from the iframe URL; anything else falls back to auto-detection. */
export function parseWidgetLocale(value: unknown): Locale | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toLowerCase();
  return SUPPORTED.has(code) ? (code as Locale) : null;
}
