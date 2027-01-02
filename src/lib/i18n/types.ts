export type Locale =
  | "ru"
  | "en"
  | "de"
  | "es"
  | "uk"
  | "it"
  | "fr"
  | "be"
  | "zh"
  | "ja"
  | "ko"
  | "pt"
  | "hi"
  | "tr"
  | "pl";

type GreetingFn = (name: string) => string;

type LandingCard = { title: string; desc: string };

export type DemoChatLine =
  { kind: "bot" | "user"; text: string } | { kind: "buttons"; items: string[] };

export interface DemoBot {
  name: string;
  chat: DemoChatLine[];
}

export interface Translation {
  landing: {
    navFeatures: string;
    navHow: string;
    marketplace: string;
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
    features: LandingCard[];
    steps: LandingCard[];
    ctaTitle: string;
    ctaSubtitle: string;
    start: string;
    /** Hero demo cards: rotating mini-bots. */
    demoSubtitle: string;
    demoBots: DemoBot[];
    /** Bottom-of-page FAQ: collapsible questions and answers. */
    faq: {
      title: string;
      subtitle: string;
      items: LandingCard[];
    };
  };
  /** Public marketing footer (landing and legal pages). */
  footer: {
    tagline: string;
    product: string;
    developers: string;
    legal: string;
    features: string;
    howItWorks: string;
    marketplace: string;
    dashboard: string;
    privacy: string;
    terms: string;
    rights: string;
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
    /** Required consent at signup: lead + link(Terms) + conjunction + link(Privacy) + suffix. */
    consentLead: string;
    consentTerms: string;
    consentConjunction: string;
    consentPrivacy: string;
    consentSuffix: string;
    welcomeBack: string;
    accountCreated: string;
    noAccount: string;
    hasAccount: string;
    forgotPassword: string;
    resetTitle: string;
    resetHint: string;
    sendResetLink: string;
    resetLinkCreated: string;
    resetLinkHint: string;
    openResetLink: string;
    resetIfExists: string;
    backToSignIn: string;
    resetPageSubtitle: string;
    resetChecking: string;
    resetInvalidTitle: string;
    resetInvalidHint: string;
    resetPasswordLabel: string;
    resetRepeatLabel: string;
    resetMismatch: string;
    resetSubmit: string;
    resetSuccessTitle: string;
    resetSuccessHint: string;
    resetGoSignIn: string;
    /** Second step of sign-in / sign-up: the 6-character code from the email. */
    verifyTitle: string;
    verifyHint: string;
    verifyCodeLabel: string;
    verifyBtn: string;
    resendCode: string;
    resendSent: string;
    changeEmail: string;
    devCodeNote: (code: string) => string;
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
      empty: { name: string; desc: string };
      base: { name: string; desc: string };
      quiz: { name: string; desc: string };
      support: { name: string; desc: string };
      faq: { name: string; desc: string };
      feedback: { name: string; desc: string };
      orders: { name: string; desc: string };
    };
    myTemplates: string;
    templateCommands: (count: number) => string;
    templatePublic: string;
    templatePrivate: string;
    deleteTemplate: string;
    deleteTemplateConfirm: string;
    templateDeleted: string;
    editTemplate: string;
    templateUpdated: string;
    loading: string;
    noBots: string;
    draft: string;
    editor: string;
    delete: string;
    deleteBotConfirm: string;
    botCreated: string;
    botDeleted: string;
    rename: string;
    renameSave: string;
    renameCancel: string;
    botRenamed: string;
    searchPlaceholder: string;
    filterAll: string;
    filterTelegram: string;
    filterDiscord: string;
    noResults: string;
    clearFilters: string;
    showingBots: (count: number, total: number) => string;
  };
  marketplace: {
    title: string;
    subtitle: string;
    searchPlaceholder: string;
    filterAll: string;
    /** Label above the category filter when browsing templates. */
    categoryLabel: string;
    /** Label of the marketplace sort control. */
    sortLabel: string;
    sortDefault: string;
    sortRating: string;
    sortNewest: string;
    categories: {
      engagement: string;
      support: string;
      commerce: string;
      community: string;
    };
    /** Label above the Telegram/Discord choice when starting a bot from a template. */
    platformLabel: string;
    free: string;
    publicLabel: string;
    commands: (count: number) => string;
    useTemplate: string;
    /** Copies the template into the user's own templates (dashboard). */
    saveTemplate: string;
    templateSaved: string;
    /** Dialog title when starting a bot from a template. */
    createFromTemplate: string;
    empty: string;
    noResults: string;
    loading: string;
    createHint: string;
    create: string;
    creating: string;
    created: string;
    /** Public template page at /templates/<id>. */
    templateNotFound: string;
    backToMarketplace: string;
    description: string;
    features: string;
    commandsTitle: string;
    blocksTitle: string;
    initTitle: string;
    noDescription: string;
    noBlocks: string;
    /** Accessible label of a star rating. */
    ratingAria: string;
    noRatings: string;
    /** Number of reviews of a template. */
    reviewsCount: (count: number) => string;
    reviewsTitle: string;
    reviewsEmpty: string;
    yourRating: string;
    reviewCommentLabel: string;
    reviewCommentPlaceholder: string;
    submitReview: string;
    updateReview: string;
    reviewSaved: string;
    deleteReview: string;
    reviewDeleted: string;
    signInToReview: string;
    /** Author name shown when the account has no display name. */
    anonymousAuthor: string;
    /** Line under a template title with the name of its author. */
    authorBy: (name: string) => string;
  };
  account: {
    pageTitle: string;
    backToBots: string;
    signOut: string;
    accountSettings: string;
    /** Sign-in address block: changing it needs a code sent to the new address. */
    emailSection: string;
    emailHint: string;
    newEmailPlaceholder: string;
    sendCode: string;
    emailChangeSent: string;
    emailCodeLabel: string;
    confirmEmailChange: string;
    emailChanged: string;
    cancelEmailChange: string;
    displayName: string;
    nameUsedIn: string;
    namePlaceholder: string;
    saving: string;
    saveName: string;
    passwordSection: string;
    newPasswordHint: string;
    currentPassword: string;
    currentPasswordPlaceholder: string;
    newPasswordPlaceholder: string;
    updatePassword: string;
    nameSaved: string;
    passwordUpdated: string;
    language: string;
    languageHint: string;
    saveLanguage: string;
    languageSaved: string;
    notificationsSection: string;
    notificationsHint: string;
    botDownEmailLabel: string;
    botDownEmailHint: string;
    saveNotifications: string;
    notificationsSaved: string;
    dangerZone: string;
    dangerHint: string;
    deleteAccount: string;
    deleteAccountTitle: string;
    deleteAccountBody: string;
    deleteAccountPassword: string;
    deleteAccountPasswordPlaceholder: string;
    cancel: string;
    deleteAccountForever: string;
    deleting: string;
    accountDeleted: string;
    exportSection: string;
    exportHint: string;
    exportData: string;
    exporting: string;
    exportReady: string;
  };
  /** Server-generated mail content (in-app mailbox), keyed by recipient language. */
  mails: {
    welcomeSubject: string;
    welcomeBody: (name: string | null) => string;
    legalUpdatedSubject: string;
    legalUpdatedBody: string;
    passwordChangedSubject: string;
    passwordChangedBody: string;
    passwordResetRequestedSubject: string;
    /** In-app reset mail: receives the full `/reset-password/<token>` link. */
    passwordResetRequestedBody: (link: string) => string;
    passwordResetDoneBody: string;
    signupAttemptSubject: string;
    signupAttemptBody: string;
    /** Login / sign-up confirmation code (6 uppercase letters and digits). */
    verificationCodeSubject: string;
    verificationCodeBody: (code: string, minutes: number) => string;
    /** Confirmation code for moving the account to a new email address. */
    emailChangeCodeSubject: string;
    emailChangeCodeBody: (code: string, minutes: number) => string;
    /** Security notice sent to the previous address once the change is done. */
    emailChangedSubject: string;
    emailChangedBody: (newEmail: string) => string;
    inviteSubject: string;
    inviteBody: (inviterName: string, botName: string) => string;
    /** Account deletion notice sent by an administrator. */
    accountDeletedSubject: string;
    accountDeletedBody: string;
    botDownSubject: (botName: string) => string;
    botDownBody: (botName: string, reason: string, link: string, settingsLink: string) => string;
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
  sessions: {
    title: string;
    subtitle: string;
    current: string;
    device: string;
    ip: string;
    lastSeen: string;
    signedInAt: string;
    online: string;
    offline: string;
    revoke: string;
    revoked: string;
    signOutEverywhere: string;
    signOutEverywhereConfirm: string;
    signedOutEverywhere: string;
    empty: string;
    loading: string;
    unknownDevice: string;
    unknownBrowser: string;
  };
  collab: {
    title: string;
    invitePlaceholder: string;
    invite: string;
    inviteSent: string;
    remove: string;
    removeConfirm: string;
    youAreEditor: string;
    youAreViewer: string;
    youAreOwner: string;
    sharedBadge: string;
    pendingBadge: string;
    role: string;
    roleEditor: string;
    roleViewer: string;
    permissions: string;
    permissionHost: string;
    permissionSecrets: string;
    permissionInvite: string;
    permissionData: string;
    permissionPublish: string;
    inviteLifetime: string;
    days: (days: number) => string;
    expires: string;
    changePermissions: string;
    save: string;
    roleUpdated: string;
    permissionsUpdated: string;
    viewerNoPermissions: string;
    actions: string;
    cancelInvite: string;
    cancelInviteConfirm: string;
    invitePageTitle: string;
    invitePageText: string;
    inviteJoin: string;
    inviteAccepted: string;
    inviteNotFound: string;
    inviteWrongAccount: string;
  };
  analytics: {
    title: string;
    subtitle: string;
    refresh: string;
    loading: string;
    empty: string;
    emptyHint: string;
    hint: string;
    messages: string;
    users: string;
    commands: string;
    callbacks: string;
    topTitle: string;
    noTop: string;
    periodTitle: string;
    periodLabel: string;
    period7: string;
    period30: string;
    period90: string;
    firstEvent: string;
    lastEvent: string;
  };
  journal: {
    title: string;
    subtitle: string;
    refresh: string;
    loading: string;
    empty: string;
    auditEmpty: string;
    simEmpty: string;
    filterAll: string;
    filterAudit: string;
    filterRuns: string;
    filterErrors: string;
    stats: {
      events: string;
      runs: string;
      errors: string;
      users: string;
    };
    commandsTitle: string;
    usersTitle: string;
    noCommands: string;
    noUsers: string;
    actionFlowUpdated: string;
    actionInvited: string;
    actionInviteCancelled: string;
    actionCollaboratorRemoved: string;
    actionInviteAccepted: string;
    actionRenamed: string;
    actionSecretSaved: string;
    actionSecretDeleted: string;
    summaryCommands: string;
    summaryBlocks: string;
    added: string;
    removed: string;
    edited: string;
    initChanged: string;
    by: string;
    guest: string;
    simulation: string;
    init: string;
    reset: string;
    commandRun: string;
    blockRun: string;
    userMessage: string;
    userAction: string;
    note: string;
    error: string;
    noEvents: string;
    /** Journal views: events timeline, runtime logs and the combined error view. */
    viewEvents: string;
    viewLogs: string;
    viewErrors: string;
    /** Bot availability history: uptime percentage and status chart. */
    viewStatus: string;
    statusTitle: string;
    statusEmpty: string;
    statusUptime: string;
    statusRange24h: string;
    statusRange7d: string;
    statusChartLabel: string;
    statusUp: string;
    statusDegraded: string;
    statusDown: string;
    statusUnknown: string;
    logsTitle: string;
    logsSubtitle: string;
    logsEmpty: string;
    logsNoHosting: string;
    logsSearch: string;
    logsLevelAll: string;
    logsLevelErrors: string;
    logsLevelWarnings: string;
    logsLevelInfo: string;
    logsStatus: string;
    logsErrorsCount: (count: number) => string;
    logsNoMatches: string;
    errorsTitle: string;
    errorsHint: string;
    errorsEmpty: string;
    botError: string;
    expand: string;
    collapse: string;
    today: string;
    yesterday: string;
  };
  ai: {
    /** Sidebar tab label. */
    title: string;
    hint: string;
    empty: string;
    placeholder: string;
    send: string;
    thinking: string;
    appliedOps: (count: number) => string;
    skippedOps: (count: number) => string;
    /** Header of the AI proposal card shown before the changes are applied. */
    proposalTitle: string;
    /** Explains that the proposal must be accepted before anything is saved. */
    proposalHint: string;
    accept: string;
    reject: string;
    /** Toast shown after the user dismisses an AI proposal. */
    rejected: string;
  };
  /** Live collaboration: presence, pushed chat and merged flow edits. */
  realtime: {
    live: string;
    online: (count: number) => string;
    peerSaved: (name: string) => string;
    merged: (name: string) => string;
  };
  chat: {
    title: string;
    teamTab: string;
    notesTab: string;
    directTab: string;
    teamHint: string;
    notesHint: string;
    pickPartner: string;
    noPartners: string;
    empty: string;
    placeholder: string;
    send: string;
    back: string;
    delete: string;
  };
  errors: {
    /** Fallback shown when a server error has no matching code. */
    generic: string;
    /** Another collaborator saved the flow while this editor held unsaved edits. */
    flowConflict: string;
    unauthorized: string;
    invalidEmail: string;
    /** The new address already belongs to another account. */
    emailTaken: string;
    /** The submitted address is the one already on the account. */
    emailUnchanged: string;
    /** The built-in administrator address comes from ADMIN_EMAIL. */
    adminEmailLocked: string;
    passwordTooShort: string;
    passwordRequired: string;
    invalidCredentials: string;
    invalidSession: string;
    sessionEnded: string;
    invalidResetLink: string;
    resetLinkInvalid: string;
    wrongPassword: string;
    invalidLocale: string;
    invalidBotId: string;
    invalidUserId: string;
    botNotFound: string;
    botNameRequired: string;
    botNameTooLong: (max: number) => string;
    templateNotFound: string;
    /** A review rating must be a whole number from 1 to 5. */
    invalidReviewRating: string;
    templateNameRequired: string;
    templateLimitReached: (max: number) => string;
    invalidInviteToken: string;
    invalidInviteId: string;
    inviteGone: string;
    inviteWrongAccount: string;
    cannotInviteOwner: string;
    alreadyCollaborator: string;
    inviteAlreadySent: string;
    invalidChatType: string;
    pickRecipient: string;
    messageEmpty: string;
    messageTooLong: string;
    messageNotFound: string;
    recipientNotCollaborator: string;
    accountNotFound: string;
    ownerOnly: string;
    permissionDenied: string;
    adminOnly: string;
    /** Sign-in was refused because an administrator blocked the account. */
    accountBanned: string;
    /** Only non-administrator accounts can be blocked. */
    cannotBanAdmin: string;
    /** The account's bot allowance is used up; receives the allowance. */
    botQuotaExceeded: (max: number) => string;
    /** The account already hosts its allowed number of bots; receives the limit. */
    hostingLimitExceeded: (max: number) => string;
    /** The submitted bot quota is not a valid number. */
    invalidBotQuota: string;
    collaboratorNotFound: string;
    /** Rate-limit hit; receives seconds until the window resets. */
    rateLimited: (seconds: number) => string;
    /** Too many failed sign-ins in a row; the pause length in seconds is passed. */
    loginRateLimited: (seconds: number) => string;
    invalidMailId: string;
    invalidTemplateId: string;
    /** Generic signup failure — must not reveal whether the email is registered. */
    signUpFailed: string;
    /** Signup was submitted without accepting the Terms of Use and Privacy Policy. */
    consentRequired: string;
    /** The emailed confirmation code is wrong (or the challenge burnt out). */
    invalidVerificationCode: string;
    /** The pending login/signup challenge expired — start over. */
    verificationExpired: string;
    /** SMTP is not configured on the server. */
    emailNotConfigured: string;
    /** SMTP is configured but the message could not be delivered. */
    emailDeliveryFailed: string;
    displayNameTooLong: string;
    passwordTooLong: string;
    flowTooLarge: string;
    /** Uploaded media file exceeds the per-kind size cap (size, limit in bytes). */
    mediaTooLarge: (size: number, limit: number) => string;
    mediaTypeMismatch: string;
    mediaNotFound: string;
    mediaEmpty: string;
    inviteExpired: string;
    /** Command name must be a safe Telegram/Discord identifier. */
    invalidCommandName: string;
    /** Secret name must be an env-var style identifier. */
    invalidSecretName: string;
    /** Secret value must be non-empty and bounded. */
    invalidSecretValue: string;
    /** Bot reached the per-bot secret cap; receives the cap. */
    tooManySecrets: (max: number) => string;
    /** Shown when the AI integration has no API key configured. */
    aiNotConfigured: string;
    /** OpenRouter transport/HTTP failure. */
    aiUnavailable: string;
    /** AI answered twice without a valid structured output. */
    aiStructuredOutput: string;
    httpUrlTooLong: string;
    httpBodyTooLong: string;
    /** Hosting needs a bot token secret; receives the expected env var name. */
    hostingTokenRequired: (name: string) => string;
    /** Token contains characters that cannot be written to .env. */
    invalidHostingToken: string;
    /** The requested saved version does not exist (anymore) for this bot. */
    versionNotFound: string;
    versionNameRequired: string;
    versionNameTooLong: (max: number) => string;
  };
  theme: {
    light: string;
    dark: string;
  };
  /** Per-block editor UI: placeholders, hints, headings and small actions. */
  blocks: {
    reaction: {
      big: string;
      hint: string;
    };
    ask: {
      questionPlaceholder: string;
      variablePlaceholder: string;
      hint: string;
    };
    setVariable: {
      variablePlaceholder: string;
      valuePlaceholder: string;
      hint: string;
    };
    pinMessage: {
      hint: string;
    };
    deleteMessage: {
      botLast: string;
      user: string;
      hint: string;
    };
    editMessage: {
      textPlaceholder: string;
      hint: string;
    };
    media: {
      attach: string;
      remove: string;
      kind: string;
      sourceUrl: string;
      sourceFileId: string;
      sourceFile: string;
      urlPlaceholder: string;
      fileIdPlaceholder: string;
      chooseFile: string;
      uploading: string;
      /** Max-size hint shown under the upload control (limit formatted by the caller). */
      limitHint: (limit: string) => string;
      /** Compact label of an attached uploaded file. */
      fileAttached: string;
      kinds: {
        photo: string;
        video: string;
        animation: string;
        document: string;
        audio: string;
        sticker: string;
      };
    };
    httpRequest: {
      bodyPlaceholder: string;
      variablePlaceholder: string;
      hint: string;
      presetLabel: string;
      manual: string;
      headersLabel: string;
      addHeader: string;
      removeHeader: string;
      headerNamePlaceholder: string;
      headerValuePlaceholder: string;
      presets: {
        google_sheets: { name: string; hint: string };
        notion: { name: string; hint: string };
        openai: { name: string; hint: string };
        claude: { name: string; hint: string };
      };
      fields: {
        spreadsheetId: string;
        sheet: string;
        values: string;
        apiKey: string;
        pageId: string;
        title: string;
        content: string;
        token: string;
        model: string;
        prompt: string;
      };
    };
    goto: {
      commandPlaceholder: string;
      hint: string;
    };
    delay: {
      wait: string;
      unit: string;
    };
    admin: {
      userIdPlaceholder: string;
      removeAdmin: string;
      addAdmin: string;
      hint: (max: number) => string;
      /** Label for the permission picker on the "If admin" block. */
      requiresPerm: string;
      emptyText: string;
      footerNote: string;
    };
    fsm: {
      stepPlaceholder: string;
      setHint: string;
      resetHint: string;
      ifEmptyText: string;
      ifFooterNote: string;
      variableLabel: string;
      variablePlaceholder: string;
      listenEmptyText: string;
      listenFooterNote: string;
    };
    message: {
      textPlaceholder: string;
      aboveButtonsPlaceholder: string;
      buttonTextPlaceholder: string;
      removeButton: string;
      inlineButtonKind: string;
      linkButtonKind: string;
      addButton: string;
      newButtonLabel: (n: number) => string;
      replyWithKeyboardPlaceholder: string;
      removeRow: string;
      addRow: string;
      placeholderInputPlaceholder: string;
      resize: string;
      oneTime: string;
      replyHint: (max: number) => string;
      removeKeyboardPlaceholder: string;
      removeKeyboardHint: string;
      recipientsLabel: string;
      recipientsCurrent: string;
      recipientsAll: string;
      broadcastTablePlaceholder: string;
      broadcastColumnPlaceholder: string;
      broadcastHint: string;
      scheduleLabel: string;
      scheduleNone: string;
      scheduleDaily: string;
      scheduleWeekly: string;
      scheduleInterval: string;
      scheduleTimeLabel: string;
      scheduleWeekdayLabel: string;
      scheduleEveryMinutesLabel: string;
      scheduleDailyAt: (time: string) => string;
      scheduleWeeklyAt: (weekday: string, time: string) => string;
      scheduleIntervalEvery: (minutes: number) => string;
      scheduleHint: string;
      /** Weekday names, Monday first (index 0 = Monday, matching the schedule rule). */
      weekdays: string[];
    };
    poll: {
      questionPlaceholder: string;
      optionPlaceholder: (n: number) => string;
      removeOption: string;
      addOption: string;
      hint: (min: number, max: number) => string;
    };
    quiz: {
      questionPlaceholder: string;
      correctAnswer: string;
      explanationPlaceholder: string;
      hint: string;
    };
    db: {
      tablePlaceholder: string;
      tableShortPlaceholder: string;
      columnPlaceholder: string;
      columnOptionalPlaceholder: string;
      valuePlaceholder: string;
      addValue: string;
      conditionColumnPlaceholder: string;
      conditionValuePlaceholder: string;
      addCondition: string;
      insertHint: string;
      saveToVariablePlaceholder: string;
      getHint: string;
      newValues: string;
      conditions: string;
      updateHint: string;
      deleteHint: string;
    };
    dbPairs: {
      removePair: string;
    };
    dbInit: {
      tableNamePlaceholder: string;
      removeTable: string;
      columnPlaceholder: string;
      typeText: string;
      typeInteger: string;
      typeReal: string;
      removeColumn: string;
      addColumn: string;
      addTable: string;
      hint: string;
    };
    commandsMenu: {
      allCommands: string;
      emptyHint: string;
      allShown: string;
      selectedShown: string;
      descHint: string;
    };
    selectMenu: {
      textLabel: string;
      textPlaceholder: string;
      placeholderLabel: string;
      placeholderPlaceholder: string;
      optionsLabel: (max: number) => string;
      /** Reuses poll's optionPlaceholder for the option rows. */
      variableLabel: string;
      variablePlaceholder: string;
      hint: (variable?: string) => string;
    };
    discord: {
      embedTitle: string;
      embedTitlePlaceholder: string;
      embedDescription: string;
      embedDescriptionPlaceholder: string;
      embedColor: string;
      embedHint: string;
      action: string;
      give: string;
      remove: string;
      roleIdLabel: string;
      roleIdPlaceholder: string;
      roleHint: string;
    };
  };
  /** Read-only preview rendering of blocks (editor preview panel). */
  preview: {
    emptyMessage: string;
    adminsHeader: string;
    idNotSet: string;
    noPermissions: string;
    adminIfTitle: string;
    noBlocks: string;
    nonAdminSkips: string;
    fsmStep: string;
    fsmReset: string;
    fsmIfTitle: string;
    fsmListenTitle: string;
    notSet: string;
    textLabel: string;
    commandsMenuTitle: string;
    allCommands: string;
    noneSelected: string;
    pollFallback: string;
    quizFallback: string;
    reactionPrefix: string;
    askSaves: string;
    intoVariable: (name: string) => string;
    pinNote: string;
    editNote: string;
    mediaNote: string;
    deletePrefix: string;
    deleteUserMessage: string;
    deleteBotMessage: string;
    gotoPrefix: string;
    delayNote: (seconds: number) => string;
    keyboardNote: (oneTime: boolean) => string;
    keyboardHidden: string;
    dbTables: string;
    tablesNotSet: string;
    noColumns: string;
    dbInsertPrefix: string;
    dbGetPrefix: string;
    dbDeletePrefix: string;
    allEntries: string;
    joinAnd: string;
    embedFallback: string;
    roleIdMissing: string;
    selectMenuCount: (count: number) => string;
    selectVariableNote: (name: string) => string;
    broadcastNote: (table: string, column: string) => string;
  };
  /** Notes emitted by the in-browser sandbox simulator (journal and feed). */
  simulator: {
    initStart: string;
    adminsRegistered: (n: number) => string;
    commandsMenuTelegramOnly: string;
    menuCommandsInstalled: (list: string) => string;
    menuCommandsNone: string;
    dbTablesCreated: (list: string) => string;
    dbNoTables: string;
    silentNoHandler: string;
    inlineButtonPressed: (label: string, data: string) => string;
    quizCorrect: string;
    quizWrong: (explanation?: string) => string;
    gotoTooDeep: string;
    pollFallback: string;
    quizFallback: string;
    quizDiscordSkipped: string;
    reactionNote: (emoji: string, big: boolean) => string;
    pinNothing: string;
    deleteNothing: string;
    editNothing: string;
    httpNoUrl: string;
    httpError: (method: string, url: string, msg: string) => string;
    /** The sandbox needs the server proxy for secret-bearing requests, but it is unavailable. */
    secretProxyUnavailable: string;
    /** The requested host is not allowed through the server proxy (non-public/unparseable URL). */
    httpBlockedHost: string;
    gotoTargetMissing: (command: string) => string;
    delayNote: (seconds: number) => string;
    fsmSetDiscordSkipped: string;
    fsmStepMissing: string;
    fsmResetDiscordSkipped: string;
    fsmIfDiscordSkipped: string;
    fsmIfStepMissing: string;
    dbTableMissingInit: (table: string) => string;
    dbTableMissing: (table: string) => string;
    dbInsertNoColumns: string;
    dbUpdateNoColumns: string;
    embedTelegramOnly: string;
    roleTelegramOnly: string;
    roleNote: (give: boolean, role: string) => string;
    roleMissing: string;
    selectPicked: (label: string, variable?: string) => string;
    selectMenuTelegramOnly: string;
    selectMenuNoOptions: string;
    /** Weekday names, Monday first (index 0 = Monday). */
    weekdays: string[];
    scheduleDaily: (time: string) => string;
    scheduleWeekly: (weekday: string, time: string) => string;
    scheduleInterval: (minutes: number) => string;
    scheduledSkipped: (label: string) => string;
    broadcastNote: (n: number, table: string, column: string) => string;
    broadcastNoRecipients: (table: string) => string;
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
    flowMenu: string;
    exportJson: string;
    importJson: string;
    importConfirm: string;
    importDone: (commands: number) => string;
    importErrors: {
      empty: string;
      invalidJson: string;
      notFlow: string;
      noContent: string;
      tooLarge: string;
    };
    saveAsTemplate: string;
    templateName: string;
    templateNamePlaceholder: string;
    templateNameHint: string;
    templateVisibility: string;
    templatePublic: string;
    templatePrivate: string;
    templatePublicHint: string;
    templatePrivateHint: string;
    templateDescription: string;
    templateDescriptionPlaceholder: string;
    templateFeatures: string;
    templateFeaturesPlaceholder: string;
    templateAutoOutline: string;
    templateAutoOutlineHint: string;
    saveTemplate: string;
    templateSaved: string;
    cancel: string;
    /** Download-code dialog. */
    downloadTitle: string;
    /** Checkbox: embed the bot's real secret values in the generated .env. */
    includeSecrets: string;
    includeSecretsHint: string;
    /** Shown when the current flow references no secrets. */
    noSecretsInFlow: string;
    secrets: {
      /** Sidebar tab label. */
      title: string;
      hint: string;
      nameLabel: string;
      namePlaceholder: string;
      valueLabel: string;
      valuePlaceholder: string;
      add: string;
      /** Save button while replacing the value of an existing secret. */
      save: string;
      /** Label for a stored secret (values are write-only, this is shown instead of the value). */
      stored: string;
      delete: string;
      deleteConfirm: string;
      empty: string;
      /** Editors (not owners) see the list but cannot change anything. */
      ownerOnly: string;
      saved: string;
      deleted: string;
    };
    blocksSidebar: string;
    dragHint: string;
    /** Placeholder and accessible label of the block palette search field. */
    searchBlocks: string;
    /** Shown when the palette search matches no trigger, init block or block. */
    searchNoResults: string;
    /** Accessible label of the button that clears the palette search. */
    clearSearch: string;
    preview: string;
    /** Tooltip on the drag handle that resizes the right sidebar. */
    resizePanel: string;
    initializationLabel: string;
    returnToBlocks: string;
    initSubtitle: string;
    dragInitHint: string;
    dragCmdHint: string;
    callbackTelegramOnly: string;
    dragBlocksHint: string;
    noCommands: string;
    botLabel: string;
    sandbox: {
      title: string;
      restart: string;
      tester: string;
      testerUser: string;
      stateTitle: string;
      stepLabel: string;
      varsEmpty: string;
      placeholder: string;
      send: string;
    };
    hosting: {
      /** Header button that opens the hosting dialog. */
      button: string;
      /** Header button while the bot is hosted. */
      stop: string;
      restart: string;
      title: string;
      hint: string;
      tokenLabel: string;
      tokenPlaceholder: string;
      /** Shown when a token is already stored; receives the secret name. */
      tokenConfigured: (name: string) => string;
      /** Button that reveals the input to replace the stored token. */
      changeToken: string;
      tokenRequired: string;
      start: string;
      starting: string;
      statusStopped: string;
      statusStarting: string;
      statusRunning: string;
      statusError: string;
      logTitle: string;
      noLog: string;
      started: string;
      stoppedToast: string;
      ownerOnly: string;
    };
    versions: {
      /** Right-sidebar tab title. */
      title: string;
      hint: string;
      /** Label of the always-first, live editor state. */
      current: string;
      currentHint: string;
      create: string;
      namePlaceholder: string;
      created: string;
      empty: string;
      showBlocks: string;
      hideBlocks: string;
      noBlocks: string;
      /** "Initialization" heading inside a version's block list. */
      init: string;
      /** Heading for canvas-only blocks without a command. */
      standalone: string;
      host: string;
      /** Badge on the version that is currently hosted. */
      hosted: string;
      confirmTitle: string;
      /** Ask before replacing the currently hosted version; receives old and new names. */
      confirmSwitch: (from: string, to: string) => string;
      /** Ask before restarting the already hosted version; receives its name. */
      confirmRestart: (name: string) => string;
      confirm: string;
      /** Line in the hosting dialog naming the snapshot being started. */
      hostingVersion: (name: string) => string;
      loadError: string;
      /** Restore a snapshot into the editor (reviewed before it is applied). */
      restore: string;
      restoreTitle: string;
      restoreHint: string;
      restoreConfirm: string;
      restored: string;
    };
    addFirstCommand: string;
    block: string;
    /** "+ Блок" button in the dropdown used to add blocks to containers. */
    addBlock: string;
    /** Icon button that deletes the whole command. */
    deleteCommand: string;
    /** Loading placeholder for the editor page. */
    loading: string;
    botNotFound: string;
    backToBotsList: string;
    /** Toast after the multi-block clipboard copy. */
    blocksCopied: (count: number) => string;
    selectedCount: (count: number) => string;
    selectionCopy: string;
    selectionCopyTitle: string;
    selectionDuplicate: string;
    selectionDuplicateTitle: string;
    selectionDelete: string;
    selectionDeleteTitle: string;
    descriptionPlaceholder: string;
    /** Admin capability toggles of the admin block and preview text. */
    adminPermissions: Record<
      "broadcast" | "manage_users" | "moderation" | "stats" | "settings" | "content",
      string
    >;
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
      select_menu: string;
      embed: string;
      reply_keyboard: string;
      remove_keyboard: string;
      poll: string;
      quiz: string;
      reaction: string;
      pin_message: string;
      delete_message: string;
      edit_message: string;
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
      callback: string;
      callbackHint: string;
    };
  };
}
