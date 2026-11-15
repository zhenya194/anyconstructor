import { createContext, createElement, useContext, useState, type ReactNode } from "react";

// ---------------------------------------------------------------------------
// Locale types & metadata
// ---------------------------------------------------------------------------

export type Locale = "ru" | "en" | "de" | "es" | "uk";

export const LOCALES: { code: Locale; label: string; nativeLabel: string }[] = [
  { code: "ru", label: "Russian", nativeLabel: "Русский" },
  { code: "en", label: "English", nativeLabel: "English" },
  { code: "de", label: "German", nativeLabel: "Deutsch" },
  { code: "es", label: "Spanish", nativeLabel: "Español" },
  { code: "uk", label: "Ukrainian", nativeLabel: "Українська" },
];

// ---------------------------------------------------------------------------
// Translations
// ---------------------------------------------------------------------------

type GreetingFn = (name: string) => string;

export interface Translation {
  landing: {
    navFeatures: string;
    navHow: string;
    dashboard: string;
    signIn: string;
    badge: string;
    heroTitle1: string;
    heroTitle2: string;
    heroSubtitle: string;
    createFree: string;
    howItWorks: string;
    featuresTitle: string;
    stepsTitle: string;
    ctaTitle: string;
    ctaSubtitle: string;
    start: string;
  };
  auth: {
    pageTitle: string;
    signIn: string;
    signUp: string;
    namePlaceholder: string;
    passwordPlaceholder: string;
    wait: string;
    signInBtn: string;
    signUpBtn: string;
    welcomeBack: string;
    accountCreated: string;
    noAccount: string;
    hasAccount: string;
  };
  dashboard: {
    pageTitle: string;
    greeting: GreetingFn;
    subtitle: string;
    settingsLink: string;
    signOut: string;
    totalBots: string;
    botNamePlaceholder: string;
    createBot: string;
    templateLabel: string;
    templates: {
      quiz: { name: string; desc: string };
      support: { name: string; desc: string };
      base: { name: string; desc: string };
    };
    loading: string;
    noBots: string;
    draft: string;
    editor: string;
    delete: string;
    botCreated: string;
    botDeleted: string;
    searchPlaceholder: string;
    filterAll: string;
    filterTelegram: string;
    filterDiscord: string;
    noResults: string;
    clearFilters: string;
    showingBots: (count: number, total: number) => string;
  };
  account: {
    pageTitle: string;
    backToBots: string;
    signOut: string;
    accountSettings: string;
    displayName: string;
    nameUsedIn: string;
    namePlaceholder: string;
    saving: string;
    saveName: string;
    passwordSection: string;
    newPasswordHint: string;
    newPasswordPlaceholder: string;
    updatePassword: string;
    nameSaved: string;
    passwordUpdated: string;
    language: string;
    languageHint: string;
    saveLanguage: string;
    languageSaved: string;
  };
  mail: {
    title: string;
    empty: string;
    clearAll: string;
    markAllRead: string;
    markRead: string;
    markUnread: string;
    delete: string;
    confirmClear: string;
    join: string;
  };
  collab: {
    title: string;
    invitePlaceholder: string;
    invite: string;
    inviteSent: string;
    remove: string;
    removeConfirm: string;
    youAreEditor: string;
    youAreOwner: string;
    sharedBadge: string;
    invitePageTitle: string;
    invitePageText: string;
    inviteJoin: string;
    inviteAccepted: string;
    inviteNotFound: string;
    inviteWrongAccount: string;
  };
  editor: {
    backToBots: string;
    draft: string;
    downloading: string;
    downloadCode: string;
    codeStyle: string;
    singleFile: string;
    multiFile: string;
    saving: string;
    save: string;
    saved: string;
    blocksSidebar: string;
    dragHint: string;
    fsmCategory: string;
    preview: string;
    initializationLabel: string;
    initSubtitle: string;
    dragInitHint: string;
    dragCmdHint: string;
    dragBlocksHint: string;
    noCommands: string;
    botLabel: string;
    addFirstCommand: string;
    block: string;
    messageQuickAdd: string;
    flowErrors: {
      commandNeedsName: string;
      duplicateNames: string;
    };
    dropErrors: {
      blockGoesIntoCommand: string;
      dragBlockIntoCommand: string;
      initBlockCannotBeInCommand: string;
    };
    initMeta: {
      admin: string;
      commands_menu: string;
      db_init: string;
    };
    blockMeta: {
      admin_if: string;
      set_role: string;
      message: string;
      buttons: string;
      embed: string;
      reply_keyboard: string;
      remove_keyboard: string;
      poll: string;
      quiz: string;
      reaction: string;
      pin_message: string;
      delete_message: string;
      ask: string;
      set_variable: string;
      http_request: string;
      db_insert: string;
      db_get: string;
      db_update: string;
      db_delete: string;
      goto: string;
      delay: string;
      fsm_set: string;
      fsm_listen: string;
      fsm_if: string;
      fsm_reset: string;
    };
    blockGroups: {
      message: string;
      keyboard: string;
      db: string;
      dialog: string;
      more: string;
    };
    triggers: {
      command: string;
      message: string;
    };
  };
}

const translations: Record<Locale, Translation> = {
  // ---------------------------------------------------------------------------
  // ru
  // ---------------------------------------------------------------------------
  ru: {
    landing: {
      navFeatures: "Возможности",
      navHow: "Как работает",
      dashboard: "Личный кабинет",
      signIn: "Войти",
      badge: "Telegram · Discord · Без кода",
      heroTitle1: "Боты для Telegram",
      heroTitle2: "и Discord",
      heroSubtitle:
        "Собирайте ботов для сообществ, поддержки и продаж в одном визуальном редакторе.",
      createFree: "Создать бота бесплатно",
      howItWorks: "Как это работает",
      featuresTitle: "Всё для создания бота",
      stepsTitle: "Три шага до готового бота",
      ctaTitle: "Соберите первого бота сегодня",
      ctaSubtitle: "Регистрация бесплатная.",
      start: "Начать",
    },
    auth: {
      pageTitle: "Вход и регистрация — BotForge",
      signIn: "Вход в аккаунт",
      signUp: "Создать аккаунт",
      namePlaceholder: "Имя",
      passwordPlaceholder: "Пароль",
      wait: "Подождите…",
      signInBtn: "Войти",
      signUpBtn: "Зарегистрироваться",
      welcomeBack: "С возвращением!",
      accountCreated: "Аккаунт создан — добро пожаловать!",
      noAccount: "Нет аккаунта?",
      hasAccount: "Уже есть аккаунт?",
    },
    dashboard: {
      pageTitle: "Мои боты — BotForge",
      greeting: (name) => `Привет, ${name}!`,
      subtitle: "Здесь ваши боты для Telegram и Discord.",
      settingsLink: "Настройки",
      signOut: "Выйти",
      totalBots: "Всего ботов",
      botNamePlaceholder: "Название бота",
      createBot: "Создать бота",
      templateLabel: "Шаблон",
      templates: {
        quiz: { name: "Quiz bot", desc: "Викторина с вопросами и ответами" },
        support: { name: "Support bot", desc: "Приём обращений и база данных" },
        base: { name: "Base bot", desc: "Почти пустой проект: /start, база данных и меню команд" },
      },
      loading: "Загрузка…",
      noBots: "Пока нет ботов. Создайте первого выше.",
      draft: "черновик",
      editor: "Редактор",
      delete: "Удалить",
      botCreated: "Бот создан",
      botDeleted: "Бот удалён",
      searchPlaceholder: "Поиск по названию…",
      filterAll: "Все",
      filterTelegram: "Telegram",
      filterDiscord: "Discord",
      noResults: "Боты не найдены. Попробуйте изменить параметры поиска.",
      clearFilters: "Сбросить фильтры",
      showingBots: (count, total) => `Показано ${count} из ${total} ботов`,
    },
    account: {
      pageTitle: "Настройки аккаунта — BotForge",
      backToBots: "← Боты",
      signOut: "Выйти",
      accountSettings: "Настройки аккаунта",
      displayName: "Имя",
      nameUsedIn: "Используется в приветствии и подписи аккаунта.",
      namePlaceholder: "Как вас зовут",
      saving: "Сохраняю…",
      saveName: "Сохранить имя",
      passwordSection: "Пароль",
      newPasswordHint: "Новый пароль от 6 символов.",
      newPasswordPlaceholder: "Новый пароль",
      updatePassword: "Обновить пароль",
      nameSaved: "Имя сохранено",
      passwordUpdated: "Пароль обновлён",
      language: "Язык",
      languageHint: "Язык интерфейса приложения.",
      saveLanguage: "Сохранить язык",
      languageSaved: "Язык сохранён",
    },
    mail: {
      title: "Почта",
      empty: "Писем пока нет",
      clearAll: "Очистить",
      markAllRead: "Прочитать все",
      markRead: "Прочитано",
      markUnread: "Не прочитано",
      delete: "Удалить",
      confirmClear: "Удалить все письма?",
      join: "Присоединиться",
    },
    collab: {
      title: "Соавторы",
      invitePlaceholder: "email соавтора",
      invite: "Пригласить",
      inviteSent: "Приглашение отправлено",
      remove: "Убрать",
      removeConfirm: "Убрать этого соавтора?",
      youAreEditor: "Вы соавтор — можете редактировать бота",
      youAreOwner: "Вы владелец этого бота",
      sharedBadge: "Соавтор",
      invitePageTitle: "Приглашение в проект",
      invitePageText:
        "Вас пригласили присоединиться к проекту-боту в качестве соавтора. Нажмите кнопку ниже, чтобы принять приглашение.",
      inviteJoin: "Присоединиться",
      inviteAccepted: "Вы присоединились к проекту",
      inviteNotFound: "Приглашение не найдено или уже использовано",
      inviteWrongAccount:
        "Это приглашение отправлено на другой адрес. Войдите под нужным аккаунтом.",
    },
    editor: {
      backToBots: "← Боты",
      draft: "черновик",
      downloading: "Готовлю…",
      downloadCode: "Скачать код",
      codeStyle: "Стиль кода",
      singleFile: "Один файл (bot.py)",
      multiFile: "Несколько файлов",
      saving: "Сохраняю…",
      save: "Сохранить",
      saved: "Сохранено",
      blocksSidebar: "Блоки",
      dragHint: "Перетащите блок в команду или нажмите на него.",
      fsmCategory: "FSM · Диалог (Telegram)",
      preview: "Предпросмотр",
      initializationLabel: "Инициализация",
      initSubtitle: "Общие настройки бота — работают без привязки к команде.",
      dragInitHint:
        "Перетащите сюда «Администратора», «Команды в меню» или «Базу данных» из списка слева.",
      dragCmdHint: "Перетащите сюда «Команду» или «Реакцию на сообщение» из списка слева.",
      dragBlocksHint: "Перетащите сюда блоки",
      noCommands: "Нет команд",
      botLabel: "бот",
      addFirstCommand: "Сначала добавьте команду",
      block: "Блок",
      messageQuickAdd: "Сообщение",
      flowErrors: {
        commandNeedsName: "У команды должно быть название, у реакции — текст сообщения",
        duplicateNames: "Названия команд и тексты реакций повторяются",
      },
      dropErrors: {
        blockGoesIntoCommand: "Этот блок добавляется в команду",
        dragBlockIntoCommand: "Перетащите блок в команду",
        initBlockCannotBeInCommand: "Блок инициализации нельзя добавить в команду",
      },
      initMeta: {
        admin: "Администратор",
        commands_menu: "Команды в меню",
        db_init: "База данных",
      },
      blockMeta: {
        admin_if: "Если админ",
        set_role: "Выдать/забрать роль",
        message: "Сообщение",
        buttons: "Инлайн-кнопки",
        embed: "Embed-карточка",
        reply_keyboard: "Клавиатура (под вводом)",
        remove_keyboard: "Скрыть клавиатуру",
        poll: "Опрос",
        quiz: "Викторина",
        reaction: "Реакция на сообщение",
        pin_message: "Закрепить сообщение",
        delete_message: "Удалить сообщение",
        ask: "Спросить и сохранить",
        set_variable: "Переменная",
        http_request: "HTTP-запрос",
        db_insert: "Добавить в БД",
        db_get: "Получить из БД",
        db_update: "Обновить в БД",
        db_delete: "Удалить из БД",
        goto: "Переход к команде",
        delay: "Пауза",
        fsm_set: "Перейти к шагу",
        fsm_listen: "Любое сообщение на шаге",
        fsm_if: "Если текущий шаг",
        fsm_reset: "Сбросить шаг",
      },
      blockGroups: {
        message: "Сообщение",
        keyboard: "Клавиатуры",
        db: "База данных",
        dialog: "Шаги диалога",
        more: "Ещё",
      },
      triggers: {
        command: "Команда",
        message: "Реакция на сообщение",
      },
    },
  },

  // ---------------------------------------------------------------------------
  // en
  // ---------------------------------------------------------------------------
  en: {
    landing: {
      navFeatures: "Features",
      navHow: "How it works",
      dashboard: "Dashboard",
      signIn: "Sign in",
      badge: "Telegram · Discord · No-code",
      heroTitle1: "Bots for Telegram",
      heroTitle2: "and Discord",
      heroSubtitle: "Build bots for communities, support, and sales in a single visual editor.",
      createFree: "Create bot for free",
      howItWorks: "How it works",
      featuresTitle: "Everything for bot creation",
      stepsTitle: "Three steps to a ready bot",
      ctaTitle: "Build your first bot today",
      ctaSubtitle: "Registration is free.",
      start: "Get started",
    },
    auth: {
      pageTitle: "Sign In & Sign Up — BotForge",
      signIn: "Sign in to your account",
      signUp: "Create an account",
      namePlaceholder: "Name",
      passwordPlaceholder: "Password",
      wait: "Please wait…",
      signInBtn: "Sign in",
      signUpBtn: "Create account",
      welcomeBack: "Welcome back!",
      accountCreated: "Account created — welcome!",
      noAccount: "No account?",
      hasAccount: "Already have an account?",
    },
    dashboard: {
      pageTitle: "My Bots — BotForge",
      greeting: (name) => `Hello, ${name}!`,
      subtitle: "Here are your Telegram and Discord bots.",
      settingsLink: "Settings",
      signOut: "Sign out",
      totalBots: "Total bots",
      botNamePlaceholder: "Bot name",
      createBot: "Create bot",
      templateLabel: "Template",
      templates: {
        quiz: { name: "Quiz bot", desc: "A quiz with questions and answers" },
        support: { name: "Support bot", desc: "Ticket intake with a database" },
        base: {
          name: "Base bot",
          desc: "Nearly empty project: /start, database and command menu",
        },
      },
      loading: "Loading…",
      noBots: "No bots yet. Create your first one above.",
      draft: "draft",
      editor: "Editor",
      delete: "Delete",
      botCreated: "Bot created",
      botDeleted: "Bot deleted",
      searchPlaceholder: "Search by name…",
      filterAll: "All",
      filterTelegram: "Telegram",
      filterDiscord: "Discord",
      noResults: "No bots found. Try changing your search filters.",
      clearFilters: "Reset filters",
      showingBots: (count, total) => `Showing ${count} of ${total} bots`,
    },
    account: {
      pageTitle: "Account Settings — BotForge",
      backToBots: "← Bots",
      signOut: "Sign out",
      accountSettings: "Account settings",
      displayName: "Name",
      nameUsedIn: "Used in the greeting and account signature.",
      namePlaceholder: "What's your name",
      saving: "Saving…",
      saveName: "Save name",
      passwordSection: "Password",
      newPasswordHint: "New password, at least 6 characters.",
      newPasswordPlaceholder: "New password",
      updatePassword: "Update password",
      nameSaved: "Name saved",
      passwordUpdated: "Password updated",
      language: "Language",
      languageHint: "Application interface language.",
      saveLanguage: "Save language",
      languageSaved: "Language saved",
    },
    mail: {
      title: "Mail",
      empty: "No messages yet",
      clearAll: "Clear",
      markAllRead: "Mark all read",
      markRead: "Mark as read",
      markUnread: "Mark as unread",
      delete: "Delete",
      confirmClear: "Delete all messages?",
      join: "Join",
    },
    collab: {
      title: "Co-authors",
      invitePlaceholder: "collaborator email",
      invite: "Invite",
      inviteSent: "Invitation sent",
      remove: "Remove",
      removeConfirm: "Remove this co-author?",
      youAreEditor: "You are a co-author — you can edit the bot",
      youAreOwner: "You own this bot",
      sharedBadge: "Co-author",
      invitePageTitle: "Project invitation",
      invitePageText:
        "You have been invited to join a bot project as a co-author. Click the button below to accept the invitation.",
      inviteJoin: "Join",
      inviteAccepted: "You joined the project",
      inviteNotFound: "Invitation not found or already used",
      inviteWrongAccount:
        "This invitation was sent to a different address. Sign in with the right account.",
    },
    editor: {
      backToBots: "← Bots",
      draft: "draft",
      downloading: "Preparing…",
      downloadCode: "Download code",
      codeStyle: "Code style",
      singleFile: "Single file (bot.py)",
      multiFile: "Multiple files",
      saving: "Saving…",
      save: "Save",
      saved: "Saved",
      blocksSidebar: "Blocks",
      dragHint: "Drag a block into a command or click it.",
      fsmCategory: "FSM · Dialog (Telegram)",
      preview: "Preview",
      initializationLabel: "Initialization",
      initSubtitle: "General bot settings — work without being tied to a command.",
      dragInitHint: "Drag «Admin», «Menu commands» or «Database» here from the left list.",
      dragCmdHint: "Drag «Command» or «Message reaction» here from the left list.",
      dragBlocksHint: "Drag blocks here",
      noCommands: "No commands",
      botLabel: "bot",
      addFirstCommand: "Add a command first",
      block: "Block",
      messageQuickAdd: "Message",
      flowErrors: {
        commandNeedsName: "A command must have a name, a reaction must have a message text",
        duplicateNames: "Command names and reaction texts are duplicated",
      },
      dropErrors: {
        blockGoesIntoCommand: "This block is added to a command",
        dragBlockIntoCommand: "Drag block into a command",
        initBlockCannotBeInCommand: "An init block cannot be added to a command",
      },
      initMeta: {
        admin: "Admin",
        commands_menu: "Menu commands",
        db_init: "Database",
      },
      blockMeta: {
        admin_if: "If admin",
        set_role: "Grant/revoke role",
        message: "Message",
        buttons: "Inline buttons",
        embed: "Embed card",
        reply_keyboard: "Keyboard (below input)",
        remove_keyboard: "Hide keyboard",
        poll: "Poll",
        quiz: "Quiz",
        reaction: "Message reaction",
        pin_message: "Pin message",
        delete_message: "Delete message",
        ask: "Ask and save",
        set_variable: "Variable",
        http_request: "HTTP request",
        db_insert: "Insert into DB",
        db_get: "Get from DB",
        db_update: "Update in DB",
        db_delete: "Delete from DB",
        goto: "Go to command",
        delay: "Delay",
        fsm_set: "Go to step",
        fsm_listen: "Any message at step",
        fsm_if: "If current step",
        fsm_reset: "Reset step",
      },
      blockGroups: {
        message: "Message",
        keyboard: "Keyboards",
        db: "Database",
        dialog: "Dialog steps",
        more: "More",
      },
      triggers: {
        command: "Command",
        message: "Message reaction",
      },
    },
  },

  // ---------------------------------------------------------------------------
  // de
  // ---------------------------------------------------------------------------
  de: {
    landing: {
      navFeatures: "Funktionen",
      navHow: "Wie es funktioniert",
      dashboard: "Dashboard",
      signIn: "Anmelden",
      badge: "Telegram · Discord · Ohne Code",
      heroTitle1: "Bots für Telegram",
      heroTitle2: "und Discord",
      heroSubtitle:
        "Erstellen Sie Bots für Communities, Support und Vertrieb in einem visuellen Editor.",
      createFree: "Bot kostenlos erstellen",
      howItWorks: "Wie es funktioniert",
      featuresTitle: "Alles für die Bot-Erstellung",
      stepsTitle: "Drei Schritte zum fertigen Bot",
      ctaTitle: "Erstellen Sie Ihren ersten Bot heute",
      ctaSubtitle: "Kostenlose Registrierung.",
      start: "Loslegen",
    },
    auth: {
      pageTitle: "Anmelden & Registrieren — BotForge",
      signIn: "In Konto anmelden",
      signUp: "Konto erstellen",
      namePlaceholder: "Name",
      passwordPlaceholder: "Passwort",
      wait: "Bitte warten…",
      signInBtn: "Anmelden",
      signUpBtn: "Registrieren",
      welcomeBack: "Willkommen zurück!",
      accountCreated: "Konto erstellt — willkommen!",
      noAccount: "Kein Konto?",
      hasAccount: "Bereits ein Konto?",
    },
    dashboard: {
      pageTitle: "Meine Bots — BotForge",
      greeting: (name) => `Hallo, ${name}!`,
      subtitle: "Hier sind Ihre Telegram- und Discord-Bots.",
      settingsLink: "Einstellungen",
      signOut: "Abmelden",
      totalBots: "Bots gesamt",
      botNamePlaceholder: "Bot-Name",
      createBot: "Bot erstellen",
      templateLabel: "Vorlage",
      templates: {
        quiz: { name: "Quiz bot", desc: "Ein Quiz mit Fragen und Antworten" },
        support: { name: "Support bot", desc: "Ticketannahme mit Datenbank" },
        base: {
          name: "Base bot",
          desc: "Fast leeres Projekt: /start, Datenbank und Befehlsmenü",
        },
      },
      loading: "Wird geladen…",
      noBots: "Noch keine Bots. Erstellen Sie oben den ersten.",
      draft: "Entwurf",
      editor: "Editor",
      delete: "Löschen",
      botCreated: "Bot erstellt",
      botDeleted: "Bot gelöscht",
      searchPlaceholder: "Nach Name suchen…",
      filterAll: "Alle",
      filterTelegram: "Telegram",
      filterDiscord: "Discord",
      noResults: "Keine Bots gefunden. Versuchen Sie, die Filter anzupassen.",
      clearFilters: "Filter zurücksetzen",
      showingBots: (count, total) => `${count} von ${total} Bots angezeigt`,
    },
    account: {
      pageTitle: "Kontoeinstellungen — BotForge",
      backToBots: "← Bots",
      signOut: "Abmelden",
      accountSettings: "Kontoeinstellungen",
      displayName: "Name",
      nameUsedIn: "Wird in der Begrüßung und Kontobezeichnung verwendet.",
      namePlaceholder: "Wie heißen Sie",
      saving: "Speichere…",
      saveName: "Name speichern",
      passwordSection: "Passwort",
      newPasswordHint: "Neues Passwort, mindestens 6 Zeichen.",
      newPasswordPlaceholder: "Neues Passwort",
      updatePassword: "Passwort aktualisieren",
      nameSaved: "Name gespeichert",
      passwordUpdated: "Passwort aktualisiert",
      language: "Sprache",
      languageHint: "Sprache der Anwendungsoberfläche.",
      saveLanguage: "Sprache speichern",
      languageSaved: "Sprache gespeichert",
    },
    mail: {
      title: "Posteingang",
      empty: "Noch keine Nachrichten",
      clearAll: "Leeren",
      markAllRead: "Alle als gelesen markieren",
      markRead: "Als gelesen markieren",
      markUnread: "Als ungelesen markieren",
      delete: "Löschen",
      confirmClear: "Alle Nachrichten löschen?",
      join: "Beitreten",
    },
    collab: {
      title: "Mitautoren",
      invitePlaceholder: "E-Mail des Mitautoren",
      invite: "Einladen",
      inviteSent: "Einladung gesendet",
      remove: "Entfernen",
      removeConfirm: "Diesen Mitautor entfernen?",
      youAreEditor: "Du bist Mitautor — du kannst den Bot bearbeiten",
      youAreOwner: "Du bist der Besitzer dieses Bots",
      sharedBadge: "Mitautor",
      invitePageTitle: "Einladung zum Projekt",
      invitePageText:
        "Du wurdest eingeladen, einem Bot-Projekt als Mitautor beizutreten. Klicke auf die Schaltfläche unten, um die Einladung anzunehmen.",
      inviteJoin: "Beitreten",
      inviteAccepted: "Du bist dem Projekt beigetreten",
      inviteNotFound: "Einladung nicht gefunden oder bereits verwendet",
      inviteWrongAccount:
        "Diese Einladung wurde an eine andere Adresse gesendet. Melde dich mit dem richtigen Konto an.",
    },
    editor: {
      backToBots: "← Bots",
      draft: "Entwurf",
      downloading: "Wird vorbereitet…",
      downloadCode: "Code herunterladen",
      codeStyle: "Code-Stil",
      singleFile: "Einzelne Datei (bot.py)",
      multiFile: "Mehrere Dateien",
      saving: "Speichere…",
      save: "Speichern",
      saved: "Gespeichert",
      blocksSidebar: "Blöcke",
      dragHint: "Ziehen Sie einen Block in einen Befehl oder klicken Sie darauf.",
      fsmCategory: "FSM · Dialog (Telegram)",
      preview: "Vorschau",
      initializationLabel: "Initialisierung",
      initSubtitle: "Allgemeine Bot-Einstellungen — funktionieren ohne Befehlsbindung.",
      dragInitHint:
        "Ziehen Sie «Admin», «Menübefehle» oder «Datenbank» hierher aus der linken Liste.",
      dragCmdHint: "Ziehen Sie «Befehl» oder «Nachrichtenreaktion» hierher aus der linken Liste.",
      dragBlocksHint: "Blöcke hier hineinziehen",
      noCommands: "Keine Befehle",
      botLabel: "Bot",
      addFirstCommand: "Zuerst einen Befehl hinzufügen",
      block: "Block",
      messageQuickAdd: "Nachricht",
      flowErrors: {
        commandNeedsName:
          "Ein Befehl muss einen Namen haben, eine Reaktion muss einen Nachrichtentext haben",
        duplicateNames: "Befehlsnamen und Reaktionstexte sind doppelt vorhanden",
      },
      dropErrors: {
        blockGoesIntoCommand: "Dieser Block wird einem Befehl hinzugefügt",
        dragBlockIntoCommand: "Block in einen Befehl ziehen",
        initBlockCannotBeInCommand: "Ein Init-Block kann nicht einem Befehl hinzugefügt werden",
      },
      initMeta: {
        admin: "Administrator",
        commands_menu: "Menübefehle",
        db_init: "Datenbank",
      },
      blockMeta: {
        admin_if: "Wenn Admin",
        set_role: "Rolle vergeben/entziehen",
        message: "Nachricht",
        buttons: "Inline-Schaltflächen",
        embed: "Embed-Karte",
        reply_keyboard: "Tastatur (unter Eingabe)",
        remove_keyboard: "Tastatur ausblenden",
        poll: "Umfrage",
        quiz: "Quiz",
        reaction: "Nachrichtenreaktion",
        pin_message: "Nachricht anheften",
        delete_message: "Nachricht löschen",
        ask: "Fragen und speichern",
        set_variable: "Variable",
        http_request: "HTTP-Anfrage",
        db_insert: "In DB einfügen",
        db_get: "Aus DB abrufen",
        db_update: "In DB aktualisieren",
        db_delete: "Aus DB löschen",
        goto: "Zu Befehl springen",
        delay: "Verzögerung",
        fsm_set: "Zu Schritt springen",
        fsm_listen: "Beliebige Nachricht im Schritt",
        fsm_if: "Wenn aktueller Schritt",
        fsm_reset: "Schritt zurücksetzen",
      },
      blockGroups: {
        message: "Nachricht",
        keyboard: "Tastaturen",
        db: "Datenbank",
        dialog: "Dialogschritte",
        more: "Mehr",
      },
      triggers: {
        command: "Befehl",
        message: "Nachrichtenreaktion",
      },
    },
  },

  // ---------------------------------------------------------------------------
  // es
  // ---------------------------------------------------------------------------
  es: {
    landing: {
      navFeatures: "Características",
      navHow: "Cómo funciona",
      dashboard: "Panel",
      signIn: "Iniciar sesión",
      badge: "Telegram · Discord · Sin código",
      heroTitle1: "Bots para Telegram",
      heroTitle2: "y Discord",
      heroSubtitle: "Crea bots para comunidades, soporte y ventas en un único editor visual.",
      createFree: "Crear bot gratis",
      howItWorks: "Cómo funciona",
      featuresTitle: "Todo para crear tu bot",
      stepsTitle: "Tres pasos para tu bot",
      ctaTitle: "Crea tu primer bot hoy",
      ctaSubtitle: "El registro es gratuito.",
      start: "Comenzar",
    },
    auth: {
      pageTitle: "Iniciar sesión y registrarse — BotForge",
      signIn: "Iniciar sesión en la cuenta",
      signUp: "Crear una cuenta",
      namePlaceholder: "Nombre",
      passwordPlaceholder: "Contraseña",
      wait: "Por favor espere…",
      signInBtn: "Iniciar sesión",
      signUpBtn: "Registrarse",
      welcomeBack: "¡Bienvenido de nuevo!",
      accountCreated: "Cuenta creada — ¡bienvenido!",
      noAccount: "¿No tienes cuenta?",
      hasAccount: "¿Ya tienes una cuenta?",
    },
    dashboard: {
      pageTitle: "Mis bots — BotForge",
      greeting: (name) => `¡Hola, ${name}!`,
      subtitle: "Aquí están tus bots de Telegram y Discord.",
      settingsLink: "Configuración",
      signOut: "Cerrar sesión",
      totalBots: "Total de bots",
      botNamePlaceholder: "Nombre del bot",
      createBot: "Crear bot",
      templateLabel: "Plantilla",
      templates: {
        quiz: { name: "Quiz bot", desc: "Un quiz con preguntas y respuestas" },
        support: { name: "Support bot", desc: "Gestión de consultas con base de datos" },
        base: {
          name: "Base bot",
          desc: "Proyecto casi vacío: /start, base de datos y menú de comandos",
        },
      },
      loading: "Cargando…",
      noBots: "Aún no hay bots. Crea el primero arriba.",
      draft: "borrador",
      editor: "Editor",
      delete: "Eliminar",
      botCreated: "Bot creado",
      botDeleted: "Bot eliminado",
      searchPlaceholder: "Buscar por nombre…",
      filterAll: "Todos",
      filterTelegram: "Telegram",
      filterDiscord: "Discord",
      noResults: "No se encontraron bots. Prueba a cambiar los filtros.",
      clearFilters: "Restablecer filtros",
      showingBots: (count, total) => `Mostrando ${count} de ${total} bots`,
    },
    account: {
      pageTitle: "Configuración de cuenta — BotForge",
      backToBots: "← Bots",
      signOut: "Cerrar sesión",
      accountSettings: "Configuración de cuenta",
      displayName: "Nombre",
      nameUsedIn: "Se usa en el saludo y la firma de la cuenta.",
      namePlaceholder: "¿Cómo te llamas?",
      saving: "Guardando…",
      saveName: "Guardar nombre",
      passwordSection: "Contraseña",
      newPasswordHint: "Nueva contraseña, mínimo 6 caracteres.",
      newPasswordPlaceholder: "Nueva contraseña",
      updatePassword: "Actualizar contraseña",
      nameSaved: "Nombre guardado",
      passwordUpdated: "Contraseña actualizada",
      language: "Idioma",
      languageHint: "Idioma de la interfaz de la aplicación.",
      saveLanguage: "Guardar idioma",
      languageSaved: "Idioma guardado",
    },
    mail: {
      title: "Correo",
      empty: "Aún no hay mensajes",
      clearAll: "Borrar",
      markAllRead: "Marcar todos como leídos",
      markRead: "Marcar como leído",
      markUnread: "Marcar como no leído",
      delete: "Eliminar",
      confirmClear: "¿Eliminar todos los mensajes?",
      join: "Unirse",
    },
    collab: {
      title: "Coautores",
      invitePlaceholder: "email del coautor",
      invite: "Invitar",
      inviteSent: "Invitación enviada",
      remove: "Eliminar",
      removeConfirm: "¿Eliminar a este coautor?",
      youAreEditor: "Eres coautor — puedes editar el bot",
      youAreOwner: "Eres el propietario de este bot",
      sharedBadge: "Coautor",
      invitePageTitle: "Invitación al proyecto",
      invitePageText:
        "Te han invitado a unirte a un proyecto de bot como coautor. Pulsa el botón de abajo para aceptar la invitación.",
      inviteJoin: "Unirme",
      inviteAccepted: "Te has unido al proyecto",
      inviteNotFound: "Invitación no encontrada o ya utilizada",
      inviteWrongAccount:
        "Esta invitación se envió a otra dirección. Inicia sesión con la cuenta correcta.",
    },
    editor: {
      backToBots: "← Bots",
      draft: "borrador",
      downloading: "Preparando…",
      downloadCode: "Descargar código",
      codeStyle: "Estilo de código",
      singleFile: "Archivo único (bot.py)",
      multiFile: "Varios archivos",
      saving: "Guardando…",
      save: "Guardar",
      saved: "Guardado",
      blocksSidebar: "Bloques",
      dragHint: "Arrastra un bloque a un comando o haz clic en él.",
      fsmCategory: "FSM · Diálogo (Telegram)",
      preview: "Vista previa",
      initializationLabel: "Inicialización",
      initSubtitle: "Configuración general del bot — funciona sin estar vinculado a un comando.",
      dragInitHint:
        "Arrastra «Admin», «Comandos de menú» o «Base de datos» aquí desde la lista izquierda.",
      dragCmdHint: "Arrastra «Comando» o «Reacción a mensaje» aquí desde la lista izquierda.",
      dragBlocksHint: "Arrastra bloques aquí",
      noCommands: "Sin comandos",
      botLabel: "bot",
      addFirstCommand: "Primero añade un comando",
      block: "Bloque",
      messageQuickAdd: "Mensaje",
      flowErrors: {
        commandNeedsName:
          "Un comando debe tener un nombre, una reacción debe tener un texto de mensaje",
        duplicateNames: "Los nombres de los comandos y los textos de reacción están duplicados",
      },
      dropErrors: {
        blockGoesIntoCommand: "Este bloque se añade a un comando",
        dragBlockIntoCommand: "Arrastra el bloque a un comando",
        initBlockCannotBeInCommand: "Un bloque de inicio no puede añadirse a un comando",
      },
      initMeta: {
        admin: "Administrador",
        commands_menu: "Comandos de menú",
        db_init: "Base de datos",
      },
      blockMeta: {
        admin_if: "Si es admin",
        set_role: "Otorgar/revocar rol",
        message: "Mensaje",
        buttons: "Botones inline",
        embed: "Tarjeta embed",
        reply_keyboard: "Teclado (bajo entrada)",
        remove_keyboard: "Ocultar teclado",
        poll: "Encuesta",
        quiz: "Cuestionario",
        reaction: "Reacción a mensaje",
        pin_message: "Fijar mensaje",
        delete_message: "Eliminar mensaje",
        ask: "Preguntar y guardar",
        set_variable: "Variable",
        http_request: "Solicitud HTTP",
        db_insert: "Insertar en BD",
        db_get: "Obtener de BD",
        db_update: "Actualizar en BD",
        db_delete: "Eliminar de BD",
        goto: "Ir al comando",
        delay: "Retraso",
        fsm_set: "Ir al paso",
        fsm_listen: "Cualquier mensaje en el paso",
        fsm_if: "Si el paso actual",
        fsm_reset: "Restablecer paso",
      },
      blockGroups: {
        message: "Mensaje",
        keyboard: "Teclados",
        db: "Base de datos",
        dialog: "Pasos del diálogo",
        more: "Más",
      },
      triggers: {
        command: "Comando",
        message: "Reacción a mensaje",
      },
    },
  },

  // ---------------------------------------------------------------------------
  // uk
  // ---------------------------------------------------------------------------
  uk: {
    landing: {
      navFeatures: "Можливості",
      navHow: "Як працює",
      dashboard: "Особистий кабінет",
      signIn: "Увійти",
      badge: "Telegram · Discord · Без коду",
      heroTitle1: "Боти для Telegram",
      heroTitle2: "та Discord",
      heroSubtitle:
        "Створюйте ботів для спільнот, підтримки та продажу в одному візуальному редакторі.",
      createFree: "Створити бота безкоштовно",
      howItWorks: "Як це працює",
      featuresTitle: "Все для створення бота",
      stepsTitle: "Три кроки до готового бота",
      ctaTitle: "Створіть першого бота сьогодні",
      ctaSubtitle: "Реєстрація безкоштовна.",
      start: "Почати",
    },
    auth: {
      pageTitle: "Вхід і реєстрація — BotForge",
      signIn: "Вхід до акаунту",
      signUp: "Створити акаунт",
      namePlaceholder: "Ім'я",
      passwordPlaceholder: "Пароль",
      wait: "Зачекайте…",
      signInBtn: "Увійти",
      signUpBtn: "Зареєструватися",
      welcomeBack: "З поверненням!",
      accountCreated: "Акаунт створено — ласкаво просимо!",
      noAccount: "Немає акаунту?",
      hasAccount: "Вже є акаунт?",
    },
    dashboard: {
      pageTitle: "Мої боти — BotForge",
      greeting: (name) => `Привіт, ${name}!`,
      subtitle: "Тут ваші боти для Telegram та Discord.",
      settingsLink: "Налаштування",
      signOut: "Вийти",
      totalBots: "Всього ботів",
      botNamePlaceholder: "Назва бота",
      createBot: "Створити бота",
      templateLabel: "Шаблон",
      templates: {
        quiz: { name: "Quiz bot", desc: "Вікторина з питаннями та відповідями" },
        support: { name: "Support bot", desc: "Прийом звернень і база даних" },
        base: {
          name: "Base bot",
          desc: "Майже порожній проєкт: /start, база даних і меню команд",
        },
      },
      loading: "Завантаження…",
      noBots: "Поки немає ботів. Створіть першого вище.",
      draft: "чернетка",
      editor: "Редактор",
      delete: "Видалити",
      botCreated: "Бот створений",
      botDeleted: "Бот видалений",
      searchPlaceholder: "Пошук за назвою…",
      filterAll: "Всі",
      filterTelegram: "Telegram",
      filterDiscord: "Discord",
      noResults: "Ботів не знайдено. Спробуйте змінити фільтри пошуку.",
      clearFilters: "Скинути фільтри",
      showingBots: (count, total) => `Показано ${count} з ${total} ботів`,
    },
    account: {
      pageTitle: "Налаштування акаунту — BotForge",
      backToBots: "← Боти",
      signOut: "Вийти",
      accountSettings: "Налаштування акаунту",
      displayName: "Ім'я",
      nameUsedIn: "Використовується у привітанні та підписі акаунту.",
      namePlaceholder: "Як вас звати",
      saving: "Зберігаю…",
      saveName: "Зберегти ім'я",
      passwordSection: "Пароль",
      newPasswordHint: "Новий пароль від 6 символів.",
      newPasswordPlaceholder: "Новий пароль",
      updatePassword: "Оновити пароль",
      nameSaved: "Ім'я збережено",
      passwordUpdated: "Пароль оновлено",
      language: "Мова",
      languageHint: "Мова інтерфейсу застосунку.",
      saveLanguage: "Зберегти мову",
      languageSaved: "Мову збережено",
    },
    mail: {
      title: "Пошта",
      empty: "Листів поки немає",
      clearAll: "Очистити",
      markAllRead: "Прочитати всі",
      markRead: "Прочитано",
      markUnread: "Не прочитано",
      delete: "Видалити",
      confirmClear: "Видалити всі листи?",
      join: "Приєднатися",
    },
    collab: {
      title: "Співавтори",
      invitePlaceholder: "email співавтора",
      invite: "Запросити",
      inviteSent: "Запрошення надіслано",
      remove: "Прибрати",
      removeConfirm: "Прибрати цього співавтора?",
      youAreEditor: "Ви співавтор — можете редагувати бота",
      youAreOwner: "Ви власник цього бота",
      sharedBadge: "Співавтор",
      invitePageTitle: "Запрошення до проєкту",
      invitePageText:
        "Вас запросили приєднатися до проєкту-бота як співавтора. Натисніть кнопку нижче, щоб прийняти запрошення.",
      inviteJoin: "Приєднатися",
      inviteAccepted: "Ви приєдналися до проєкту",
      inviteNotFound: "Запрошення не знайдено або вже використано",
      inviteWrongAccount:
        "Це запрошення надіслано на іншу адресу. Увійдіть під потрібним обліковим записом.",
    },
    editor: {
      backToBots: "← Боти",
      draft: "чернетка",
      downloading: "Готую…",
      downloadCode: "Завантажити код",
      codeStyle: "Стиль коду",
      singleFile: "Один файл (bot.py)",
      multiFile: "Кілька файлів",
      saving: "Зберігаю…",
      save: "Зберегти",
      saved: "Збережено",
      blocksSidebar: "Блоки",
      dragHint: "Перетягніть блок у команду або натисніть на нього.",
      fsmCategory: "FSM · Діалог (Telegram)",
      preview: "Попередній перегляд",
      initializationLabel: "Ініціалізація",
      initSubtitle: "Загальні налаштування бота — працюють без прив'язки до команди.",
      dragInitHint:
        "Перетягніть сюди «Адміністратора», «Команди в меню» або «Базу даних» зі списку ліворуч.",
      dragCmdHint: "Перетягніть сюди «Команду» або «Реакцію на повідомлення» зі списку ліворуч.",
      dragBlocksHint: "Перетягніть сюди блоки",
      noCommands: "Немає команд",
      botLabel: "бот",
      addFirstCommand: "Спочатку додайте команду",
      block: "Блок",
      messageQuickAdd: "Повідомлення",
      flowErrors: {
        commandNeedsName: "Команда повинна мати назву, реакція — текст повідомлення",
        duplicateNames: "Назви команд та тексти реакцій повторюються",
      },
      dropErrors: {
        blockGoesIntoCommand: "Цей блок додається до команди",
        dragBlockIntoCommand: "Перетягніть блок до команди",
        initBlockCannotBeInCommand: "Блок ініціалізації не можна додати до команди",
      },
      initMeta: {
        admin: "Адміністратор",
        commands_menu: "Команди в меню",
        db_init: "База даних",
      },
      blockMeta: {
        admin_if: "Якщо адмін",
        set_role: "Видати/забрати роль",
        message: "Повідомлення",
        buttons: "Інлайн-кнопки",
        embed: "Embed-картка",
        reply_keyboard: "Клавіатура (під вводом)",
        remove_keyboard: "Сховати клавіатуру",
        poll: "Опитування",
        quiz: "Вікторина",
        reaction: "Реакція на повідомлення",
        pin_message: "Закріпити повідомлення",
        delete_message: "Видалити повідомлення",
        ask: "Запитати і зберегти",
        set_variable: "Змінна",
        http_request: "HTTP-запит",
        db_insert: "Додати до БД",
        db_get: "Отримати з БД",
        db_update: "Оновити в БД",
        db_delete: "Видалити з БД",
        goto: "Перейти до команди",
        delay: "Пауза",
        fsm_set: "Перейти до кроку",
        fsm_listen: "Будь-яке повідомлення на кроці",
        fsm_if: "Якщо поточний крок",
        fsm_reset: "Скинути крок",
      },
      blockGroups: {
        message: "Повідомлення",
        keyboard: "Клавіатури",
        db: "База даних",
        dialog: "Кроки діалогу",
        more: "Ще",
      },
      triggers: {
        command: "Команда",
        message: "Реакція на повідомлення",
      },
    },
  },
};

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

interface LocaleContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Translation;
}

export const LocaleContext = createContext<LocaleContextValue | null>(null);

interface LocaleProviderProps {
  initialLocale?: Locale;
  children: ReactNode;
}

export function LocaleProvider({ initialLocale, children }: LocaleProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    if (initialLocale && SUPPORTED.has(initialLocale)) return initialLocale;
    if (typeof localStorage !== "undefined") {
      const stored = localStorage.getItem("locale");
      if (stored && SUPPORTED.has(stored)) return stored as Locale;
    }
    return getSystemLocale();
  });

  function setLocale(next: Locale) {
    setLocaleState(next);
    if (typeof localStorage !== "undefined") {
      localStorage.setItem("locale", next);
    }
    if (typeof document !== "undefined") {
      document.documentElement.lang = next;
    }
  }

  const value: LocaleContextValue = {
    locale,
    setLocale,
    t: translations[locale] ?? translations.en,
  };

  return createElement(LocaleContext.Provider, { value }, children);
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useTranslation() {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error("useTranslation must be used within a LocaleProvider");
  return ctx;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SUPPORTED = new Set<string>(LOCALES.map((l) => l.code));

export function getSystemLocale(): Locale {
  if (typeof navigator === "undefined") return "en";
  const lang = navigator.language ?? "";
  const code = lang.split("-")[0]?.toLowerCase() ?? "";
  return SUPPORTED.has(code) ? (code as Locale) : "en";
}

export function resolveInitialLocale(storedLocale: string | null): Locale {
  if (storedLocale && SUPPORTED.has(storedLocale)) return storedLocale as Locale;
  return getSystemLocale();
}
