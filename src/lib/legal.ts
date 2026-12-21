import type { Locale } from "./i18n";

export interface LegalSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface LegalDocument {
  title: string;
  intro: string;
  sections: LegalSection[];
}

/**
 * Version of the legal documents. Bump it together with the "lastUpdated"
 * date; the server compares it with the last announced version and notifies
 * every account by in-app mail and email when it changes.
 */
export const LEGAL_VERSION = "2026-12-21";

export interface LegalContent {
  privacy: LegalDocument;
  terms: LegalDocument;
  lastUpdated: string;
  backHome: string;
}

const en: LegalContent = {
  lastUpdated: "Last updated: December 21, 2026",
  backHome: "Back to home",
  privacy: {
    title: "Privacy Policy",
    intro:
      "This Privacy Policy explains what data AnyConstructor collects, why we collect it, and how we protect it. The short version: we do not sell your personal data to anyone, and we do not share it with advertisers or data brokers.",
    sections: [
      {
        heading: "1. Who we are",
        paragraphs: [
          "AnyConstructor is a service for building and hosting Telegram and Discord bots with a visual editor. In this policy, “AnyConstructor”, “we” and “us” refer to the team that operates the service. If you have any questions about this policy, contact us at test@example.com.",
        ],
      },
      {
        heading: "2. What data we collect",
        paragraphs: ["We only collect what is needed to run the service:"],
        bullets: [
          "Account data: your email address, display name, password hash, language and interface theme.",
          "Bot data: the names, scenarios, commands, message texts, variables and (encrypted) secrets of the bots you create.",
          "Technical data: session identifiers, sign-in times, IP address and coarse device/browser information used to secure your account.",
          "Usage data: events inside the editor (saving a flow, running a simulation, inviting a collaborator) that we store to show you the project journal and to diagnose errors.",
          "Support data: messages you send us, including in-app mail and chat.",
          "Marketplace reviews: the rating, comment, your display name and the dates you publish on a template page.",
        ],
      },
      {
        heading: "3. We do not sell your data",
        paragraphs: [
          "We do not sell, rent or trade personal data to third parties. We do not share it with advertising networks, data brokers or analytics companies that build profiles of you. AnyConstructor has no third-party advertising trackers.",
          "We may disclose data only when strictly required by law, to protect the rights and safety of our users, or to investigate abuse — and only to the extent necessary.",
        ],
      },
      {
        heading: "4. How we use your data",
        paragraphs: ["We use the data described above to:"],
        bullets: [
          "create and secure your account and confirm your email address;",
          "save your bots and templates and let you collaborate on them;",
          "host and run the bots you publish on Telegram or Discord;",
          "detect abuse, spam and security incidents;",
          "answer support requests and send essential service emails (password reset, security notices, welcome mail).",
        ],
      },
      {
        heading: "5. Service providers",
        paragraphs: [
          "We use a small number of infrastructure providers to operate AnyConstructor — for example a hosting provider, a transactional email provider and, if you enable AI features, an AI model provider. These providers process data only on our instructions and are not allowed to use it for their own purposes or to sell it.",
          "Bots you connect to Telegram or Discord exchange messages with those platforms under their own privacy policies. We do not control how Telegram or Discord handle data on their side.",
        ],
      },
      {
        heading: "6. Cookies and local storage",
        paragraphs: [
          "We use a session cookie to keep you signed in. We also use your browser's local storage to remember your language and theme choice. We do not use advertising or cross-site tracking cookies. You can clear this data in your browser settings, though you will be signed out.",
        ],
      },
      {
        heading: "7. Storage and deletion",
        paragraphs: [
          "Data is stored for as long as your account exists. You can delete individual bots, templates, messages and your own reviews at any time. We may also remove any review that violates the Terms of Use. You can permanently delete your account in the account settings page; this removes your profile and the bots, templates, secrets, sessions and personal mail associated with it. Some backups may retain copies for a short period before being overwritten.",
          "We keep minimal records required by law (for example payment receipts) for the period the law requires.",
        ],
      },
      {
        heading: "8. Your rights",
        paragraphs: [
          "Depending on where you live, you may have the right to access, correct, export, restrict or delete your personal data, and to object to certain processing. You can exercise most of these rights directly in account settings, or by contacting us. We will respond within the period required by applicable law.",
        ],
      },
      {
        heading: "9. Security",
        paragraphs: [
          "Passwords are stored as hashes, secrets used by your bots are encrypted, and access to production data is limited to the people who need it to run the service. No system is perfectly secure, but we take reasonable technical and organizational measures to protect your data.",
        ],
      },
      {
        heading: "10. Children",
        paragraphs: [
          "AnyConstructor is not intended for children under 16, and we do not knowingly collect data from them. If you believe a child has created an account, contact us and we will remove it.",
        ],
      },
      {
        heading: "11. Changes to this policy",
        paragraphs: [
          "We may update this policy as the service evolves. The date at the top shows when it was last changed. If the changes are significant, we will notify you by email or in the app before they take effect.",
        ],
      },
      {
        heading: "12. Contact",
        paragraphs: ["Questions about privacy? Write to test@example.com."],
      },
    ],
  },
  terms: {
    title: "Terms of Use",
    intro:
      "These terms govern your use of AnyConstructor. By creating an account or using the service, you agree to them. Please read them carefully.",
    sections: [
      {
        heading: "1. The service",
        paragraphs: [
          "AnyConstructor lets you build, test, export and host bots for Telegram and Discord through a visual editor, and use templates from the marketplace.",
        ],
      },
      {
        heading: "2. Your account",
        paragraphs: [
          "You must provide accurate information and keep your password and access tokens secret. You are responsible for activity under your account. Accounts are personal: do not share your credentials. Tell us immediately if you suspect unauthorized access.",
        ],
      },
      {
        heading: "3. Acceptable use",
        paragraphs: ["You may not use AnyConstructor to:"],
        bullets: [
          "break the law or the rules of Telegram, Discord or any other platform you connect;",
          "send spam, run mass unsolicited messaging, or mislead people about who is behind a bot;",
          "distribute malware, phishing links or content that infringes someone else's rights;",
          "harass, threaten or discriminate against people;",
          "attempt to access other users' accounts, data or bots;",
          "overload, probe or bypass the limits of the service.",
        ],
      },
      {
        heading: "4. Your content",
        paragraphs: [
          "You own the scenarios, texts, templates and other content you create. You grant us a limited license to store, process and transmit that content only to operate the service for you and, for templates you publish publicly, to show and let others copy them from the marketplace.",
          "You are responsible for the content and for having the rights to use it.",
          "Reviews and comments you post on marketplace templates are public and appear right away. You are responsible for what you write. We may remove any review at any time without notice if it is unlawful, abusive, spam or otherwise violates these terms.",
        ],
      },
      {
        heading: "5. Availability and changes",
        paragraphs: [
          "We work to keep AnyConstructor available but do not guarantee uninterrupted operation. We may change, suspend or discontinue features. If we discontinue the service entirely, we will give reasonable notice so you can export your bots and data.",
        ],
      },
      {
        heading: "6. Disclaimer",
        paragraphs: [
          "The service is provided “as is” and “as available”, without warranties of any kind to the extent permitted by law. We do not guarantee that a bot will work on every platform update or that AI-generated changes will be correct.",
        ],
      },
      {
        heading: "7. Limitation of liability",
        paragraphs: [
          "To the extent permitted by law, we are not liable for indirect, incidental or consequential damages, lost profits or lost data arising from your use of the service. Our total liability is limited to the maximum extent permitted by law.",
        ],
      },
      {
        heading: "8. Termination",
        paragraphs: [
          "You can stop using AnyConstructor and delete your account at any time. We may suspend or terminate accounts that violate these terms, harm other users or expose us to legal risk. Sections that by their nature should survive termination (for example liability limits) remain in effect.",
        ],
      },
      {
        heading: "9. Changes to these terms",
        paragraphs: [
          "We may update these terms. The date at the top shows the latest version. Material changes will be announced by email or in the app before they apply. Continuing to use AnyConstructor after that means you accept the updated terms.",
        ],
      },
      {
        heading: "10. Contact",
        paragraphs: ["Questions about these terms? Write to test@example.com."],
      },
    ],
  },
};

const ru: LegalContent = {
  lastUpdated: "Последнее обновление: 21 декабря 2026",
  backHome: "На главную",
  privacy: {
    title: "Политика конфиденциальности",
    intro:
      "Эта политика объясняет, какие данные AnyConstructor собирает, зачем они нужны и как мы их защищаем. Коротко: мы не продаём ваши персональные данные и не передаём их рекламным сетям или брокерам данных.",
    sections: [
      {
        heading: "1. Кто мы",
        paragraphs: [
          "AnyConstructor — сервис для сборки и хостинга ботов для Telegram и Discord в визуальном редакторе. В этой политике «AnyConstructor», «мы» — команда, которая поддерживает сервис. По любым вопросам о политике пишите на test@example.com.",
        ],
      },
      {
        heading: "2. Какие данные мы собираем",
        paragraphs: ["Мы собираем только то, что необходимо для работы сервиса:"],
        bullets: [
          "Данные аккаунта: адрес электронной почты, отображаемое имя, хэш пароля, язык и тема интерфейса.",
          "Данные ботов: названия, сценарии, команды, тексты сообщений, переменные и (в зашифрованном виде) секреты созданных вами ботов.",
          "Технические данные: идентификаторы сессий, время входа, IP-адрес и общие сведения об устройстве и браузере — они нужны для защиты аккаунта.",
          "Данные об использовании: события в редакторе (сохранение сценария, запуск симуляции, приглашение коллеги), которые хранятся, чтобы показывать журнал проекта и находить ошибки.",
          "Данные обращений: сообщения, которые вы нам пишете, в том числе во внутренней почте и чате.",
          "Отзывы в маркетплейсе: оценка, комментарий, отображаемое имя и даты, которые вы публикуете на странице шаблона.",
        ],
      },
      {
        heading: "3. Мы не продаём ваши данные",
        paragraphs: [
          "Мы не продаём, не сдаём в аренду и не обмениваем персональные данные третьим лицам. Мы не передаём их рекламным сетям, брокерам данных и аналитическим сервисам, которые строят профили пользователей. Рекламных сторонних трекеров в AnyConstructor нет.",
          "Данные могут быть раскрыты только если этого прямо требует закон, для защиты прав и безопасности пользователей или для расследования злоупотреблений — и только в необходимом объёме.",
        ],
      },
      {
        heading: "4. Как мы используем данные",
        paragraphs: ["Перечисленные данные нужны, чтобы:"],
        bullets: [
          "создать и защитить аккаунт и подтвердить адрес электронной почты;",
          "сохранять ваших ботов и шаблоны и давать возможность работать над ними вместе;",
          "размещать и запускать ботов, которых вы публикуете в Telegram или Discord;",
          "выявлять спам, злоупотребления и инциденты безопасности;",
          "отвечать на обращения и отправлять служебные письма (сброс пароля, уведомления о безопасности, приветственное письмо).",
        ],
      },
      {
        heading: "5. Поставщики услуг",
        paragraphs: [
          "Для работы AnyConstructor мы используем небольшое число инфраструктурных подрядчиков — например хостинг, сервис транзакционных писем и, если вы включаете функции ИИ, поставщика модели ИИ. Эти подрядчики обрабатывают данные только по нашим инструкциям и не вправе использовать их в своих целях или продавать.",
          "Боты, подключённые к Telegram или Discord, обмениваются сообщениями с этими платформами по их собственным политикам конфиденциальности. Мы не контролируем, как Telegram и Discord обрабатывают данные на своей стороне.",
        ],
      },
      {
        heading: "6. Cookies и локальное хранилище",
        paragraphs: [
          "Мы используем сессионную cookie, чтобы вы оставались в аккаунте. В локальном хранилище браузера мы запоминаем выбранные язык и тему. Рекламных и межсайтовых трекинг-cookie мы не используем. Эти данные можно очистить в настройках браузера, но после этого придётся войти заново.",
        ],
      },
      {
        heading: "7. Хранение и удаление",
        paragraphs: [
          "Данные хранятся, пока существует ваш аккаунт. Отдельных ботов, шаблоны, сообщения и собственные отзывы можно удалить в любой момент. Мы также можем удалить любой отзыв, нарушающий условия использования. Аккаунт можно безвозвратно удалить в настройках — вместе с ним удаляются профиль, боты, шаблоны, секреты, сессии и личная почта. Копии могут оставаться в резервных копиях непродолжительное время, пока не будут перезаписаны.",
          "Минимальные записи, которые требует закон (например, платёжные квитанции), хранятся установленный законом срок.",
        ],
      },
      {
        heading: "8. Ваши права",
        paragraphs: [
          "В зависимости от законодательства вашей страны вы можете иметь право на доступ, исправление, экспорт, ограничение обработки и удаление персональных данных, а также право возражать против отдельной обработки. Большую часть прав можно реализовать в настройках аккаунта или через обращение к нам. Мы ответим в срок, установленный применимым законом.",
        ],
      },
      {
        heading: "9. Безопасность",
        paragraphs: [
          "Пароли хранятся в виде хэшей, секреты ботов шифруются, а доступ к рабочим данным есть только у тех, кому он нужен для поддержки сервиса. Абсолютно защищённых систем не бывает, но мы принимаем разумные технические и организационные меры для защиты данных.",
        ],
      },
      {
        heading: "10. Дети",
        paragraphs: [
          "AnyConstructor не предназначен для детей младше 16 лет, и мы сознательно не собираем их данные. Если вы считаете, что ребёнок создал аккаунт, напишите нам — мы его удалим.",
        ],
      },
      {
        heading: "11. Изменения политики",
        paragraphs: [
          "Политика может обновляться вместе с сервисом. Дата в начале страницы показывает, когда она менялась последний раз. Если изменения существенные, мы сообщим о них по почте или в приложении до вступления в силу.",
        ],
      },
      {
        heading: "12. Связаться с нами",
        paragraphs: ["Вопросы о конфиденциальности? Пишите на test@example.com."],
      },
    ],
  },
  terms: {
    title: "Условия использования",
    intro:
      "Эти условия регулируют использование AnyConstructor. Создавая аккаунт или пользуясь сервисом, вы соглашаетесь с ними. Пожалуйста, прочитайте их внимательно.",
    sections: [
      {
        heading: "1. Сервис",
        paragraphs: [
          "AnyConstructor позволяет собирать, тестировать, экспортировать и размещать ботов для Telegram и Discord в визуальном редакторе и использовать шаблоны из маркетплейса.",
        ],
      },
      {
        heading: "2. Аккаунт",
        paragraphs: [
          "Вы обязуетесь указывать достоверные данные и хранить пароль и токены доступа в тайне. Вы отвечаете за действия под вашим аккаунтом. Аккаунт личный: не передавайте учётные данные другим. Если вы подозреваете несанкционированный доступ, сразу сообщите нам.",
        ],
      },
      {
        heading: "3. Допустимое использование",
        paragraphs: ["Запрещено использовать AnyConstructor, чтобы:"],
        bullets: [
          "нарушать закон или правила Telegram, Discord и других подключаемых платформ;",
          "рассылать спам, вести массовые нежелательные сообщения или вводить людей в заблуждение о том, кто стоит за ботом;",
          "распространять вредоносное ПО, фишинговые ссылки или контент, нарушающий чужие права;",
          "преследовать, угрожать или дискриминировать людей;",
          "пытаться получить доступ к чужим аккаунтам, данным или ботам;",
          "перегружать сервис, обходить его лимиты или исследовать его уязвимости без разрешения.",
        ],
      },
      {
        heading: "4. Ваш контент",
        paragraphs: [
          "Сценарии, тексты, шаблоны и другой созданный вами контент принадлежат вам. Вы предоставляете нам ограниченную лицензию на хранение, обработку и передачу этого контента только для работы сервиса в ваших интересах, а для шаблонов, опубликованных публично, — чтобы показывать их и разрешать другим копировать из маркетплейса.",
          "Вы отвечаете за контент и за наличие прав на его использование.",
          "Отзывы и комментарии к шаблонам маркетплейса публичны и появляются сразу. Вы сами отвечаете за то, что пишете. Мы можем удалить любой отзыв в любой момент без предупреждения, если он незаконен, оскорбителен, является спамом или иначе нарушает эти условия.",
        ],
      },
      {
        heading: "5. Доступность и изменения",
        paragraphs: [
          "Мы стараемся поддерживать AnyConstructor в рабочем состоянии, но не гарантируем бесперебойную работу. Мы можем изменять, приостанавливать или прекращать отдельные функции. Если сервис будет закрыт полностью, мы сообщим об этом заранее, чтобы вы могли экспортировать ботов и данные.",
        ],
      },
      {
        heading: "6. Отказ от гарантий",
        paragraphs: [
          "Сервис предоставляется «как есть» и «по мере доступности», без гарантий любого рода в пределах, допускаемых законом. Мы не гарантируем, что бот будет работать после каждого обновления платформы или что изменения, сгенерированные ИИ, окажутся корректными.",
        ],
      },
      {
        heading: "7. Ограничение ответственности",
        paragraphs: [
          "В пределах, допускаемых законом, мы не отвечаем за косвенные, случайные или последующие убытки, упущенную выгоду и потерю данных, возникшие из-за использования сервиса. Совокупная ответственность ограничена в максимальной степени, допускаемой законом.",
        ],
      },
      {
        heading: "8. Прекращение",
        paragraphs: [
          "Вы можете перестать пользоваться AnyConstructor и удалить аккаунт в любой момент. Мы можем приостановить или закрыть аккаунты, которые нарушают эти условия, вредят другим пользователям или создают для нас правовые риски. Положения, которые по смыслу должны действовать после прекращения (например, ограничение ответственности), сохраняют силу.",
        ],
      },
      {
        heading: "9. Изменения условий",
        paragraphs: [
          "Мы можем обновлять эти условия. Дата в начале страницы показывает актуальную версию. О существенных изменениях мы сообщим по почте или в приложении до их вступления в силу. Продолжая пользоваться AnyConstructor после этого, вы принимаете обновлённые условия.",
        ],
      },
      {
        heading: "10. Связаться с нами",
        paragraphs: ["Вопросы по условиям? Пишите на test@example.com."],
      },
    ],
  },
};

const documents: Partial<Record<Locale, LegalContent>> = { en, ru };

export function getLegalContent(locale: Locale): LegalContent {
  return documents[locale] ?? en;
}
