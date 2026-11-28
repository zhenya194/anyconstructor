/**
 * Localized content of the built-in marketplace templates.
 *
 * Every built-in template ships with real, locale-specific copy (questions,
 * answers, order texts and handler triggers) instead of a single Russian
 * original. `templateFlow` picks the block for the locale of the bot's owner,
 * so a bot created in Tokyo starts in Japanese and one created in Berlin in
 * German.
 */
import type { Locale } from "./i18n/types";

export type QuizQuestionCopy = {
  question: string;
  options: [string, string, string, string];
  correct: number;
  explanation: string;
};

export type QuizTemplateCopy = {
  startDescription: string;
  intro: string;
  correctHintTelegram: string;
  correctHintDiscord: string;
  continueHint: string;
  nextTrigger: string;
  nextDescription: string;
  secondIntro: string;
  finalMessage: string;
  questions: [QuizQuestionCopy, QuizQuestionCopy];
};

export type SupportTemplateCopy = {
  startDescription: string;
  greeting: string;
  askText: string;
  thanks: string;
  operatorTrigger: string;
  operatorDescription: string;
  operatorMessage: string;
};

export type FaqTemplateCopy = {
  startDescription: string;
  intro: string;
  topics: string;
  deliveryTrigger: string;
  deliveryDescription: string;
  deliveryAnswer: string;
  paymentTrigger: string;
  paymentDescription: string;
  paymentAnswer: string;
  refundTrigger: string;
  refundDescription: string;
  refundAnswer: string;
};

export type FeedbackTemplateCopy = {
  startDescription: string;
  intro: string;
  askText: string;
  thanks: string;
};

export type OrdersTemplateCopy = {
  startDescription: string;
  catalog: string;
  orderHint: string;
  orderTrigger: string;
  orderDescription: string;
  askItem: string;
  askAddress: string;
  confirmation: string;
};

export type TemplateCopy = {
  quiz: QuizTemplateCopy;
  support: SupportTemplateCopy;
  faq: FaqTemplateCopy;
  feedback: FeedbackTemplateCopy;
  orders: OrdersTemplateCopy;
};

export const TEMPLATE_COPY: Record<Locale, TemplateCopy> = {
  ru: {
    quiz: {
      startDescription: "Начать викторину",
      intro: "🧠 Викторина! Первый вопрос:",
      correctHintTelegram: "Правильный ответ подсветится сразу.",
      correctHintDiscord: "Отметьте вариант реакцией 1️⃣–4️⃣.",
      continueHint: "Напишите «ещё», чтобы продолжить.",
      nextTrigger: "ещё",
      nextDescription: "Следующий вопрос",
      secondIntro: "Второй вопрос:",
      finalMessage: "Это был последний вопрос. Напишите /start, чтобы начать заново.",
      questions: [
        {
          question: "Сколько будет 7 × 8?",
          options: ["48", "54", "56", "64"],
          correct: 2,
          explanation: "7 × 8 = 56",
        },
        {
          question: "Какой язык выполняется в браузерах?",
          options: ["Python", "JavaScript", "C++", "Java"],
          correct: 1,
          explanation: "JavaScript — язык браузеров.",
        },
      ],
    },
    support: {
      startDescription: "Начать диалог",
      greeting:
        "Здравствуйте! С чем вам помочь? Опишите проблему одним сообщением — я сохраню обращение.",
      askText: "Что у вас случилось?",
      thanks:
        "Спасибо! Обращение сохранено. Напишите «оператор», чтобы связаться с живым человеком.",
      operatorTrigger: "оператор",
      operatorDescription: "Связаться с оператором",
      operatorMessage: "Оператор подключится к диалогу в течение 5 минут 🙌",
    },
    faq: {
      startDescription: "Список вопросов",
      intro: "❓ Частые вопросы. Напишите одно из слов: «доставка», «оплата» или «возврат».",
      topics:
        "• доставка — сроки и стоимость доставки\n• оплата — способы оплаты\n• возврат — как вернуть заказ",
      deliveryTrigger: "доставка",
      deliveryDescription: "Сроки доставки",
      deliveryAnswer: "Доставляем за 2–5 рабочих дней. Стоимость — 300 ₽, бесплатно от 3000 ₽.",
      paymentTrigger: "оплата",
      paymentDescription: "Способы оплаты",
      paymentAnswer: "Принимаем карты, СБП и наличные при получении.",
      refundTrigger: "возврат",
      refundDescription: "Возврат заказа",
      refundAnswer:
        "Вернуть заказ можно в течение 14 дней. Напишите номер заказа — оператор поможет.",
    },
    feedback: {
      startDescription: "Оставить отзыв",
      intro: "💬 Нам важно ваше мнение!",
      askText: "Что вы думаете о нашем боте?",
      thanks: "Спасибо за отзыв! Мы обязательно его прочитаем.",
    },
    orders: {
      startDescription: "Каталог и заказ",
      catalog: "🛍️ Каталог:\n• Кофе в зёрнах — 900 ₽\n• Чайный набор — 650 ₽\n• Кружка — 400 ₽",
      orderHint: "Напишите «заказать», чтобы оформить заказ.",
      orderTrigger: "заказать",
      orderDescription: "Оформить заказ",
      askItem: "Что хотите заказать?",
      askAddress: "Куда доставить?",
      confirmation: "Заказ принят: {item} → {address}. Мы свяжемся с вами для подтверждения.",
    },
  },
  en: {
    quiz: {
      startDescription: "Start the quiz",
      intro: "🧠 Quiz! First question:",
      correctHintTelegram: "The correct answer is highlighted immediately.",
      correctHintDiscord: "Mark an option with a 1️⃣–4️⃣ reaction.",
      continueHint: "Type “more” to continue.",
      nextTrigger: "more",
      nextDescription: "Next question",
      secondIntro: "Second question:",
      finalMessage: "That was the last question. Type /start to begin again.",
      questions: [
        {
          question: "What is 7 × 8?",
          options: ["48", "54", "56", "64"],
          correct: 2,
          explanation: "7 × 8 = 56",
        },
        {
          question: "Which language runs in browsers?",
          options: ["Python", "JavaScript", "C++", "Java"],
          correct: 1,
          explanation: "JavaScript is the language of browsers.",
        },
      ],
    },
    support: {
      startDescription: "Start a conversation",
      greeting:
        "Hello! How can I help? Describe the problem in one message — I will save your request.",
      askText: "What happened?",
      thanks: "Thanks! Your request is saved. Type “operator” to talk to a real person.",
      operatorTrigger: "operator",
      operatorDescription: "Talk to an operator",
      operatorMessage: "An operator will join the conversation within 5 minutes 🙌",
    },
    faq: {
      startDescription: "List of questions",
      intro: "❓ FAQ. Type one of the words: “delivery”, “payment” or “refund”.",
      topics:
        "• delivery — delivery times and cost\n• payment — payment methods\n• refund — how to return an order",
      deliveryTrigger: "delivery",
      deliveryDescription: "Delivery times",
      deliveryAnswer: "We deliver in 2–5 business days. Cost is $4, free from $50.",
      paymentTrigger: "payment",
      paymentDescription: "Payment methods",
      paymentAnswer: "We accept cards, bank transfers and cash on delivery.",
      refundTrigger: "refund",
      refundDescription: "Order refund",
      refundAnswer:
        "You can return an order within 14 days. Send the order number — an operator will help.",
    },
    feedback: {
      startDescription: "Leave feedback",
      intro: "💬 Your opinion matters!",
      askText: "What do you think of our bot?",
      thanks: "Thanks for the feedback! We will definitely read it.",
    },
    orders: {
      startDescription: "Catalogue and ordering",
      catalog: "🛍️ Catalogue:\n• Coffee beans — $12\n• Tea set — $9\n• Mug — $6",
      orderHint: "Type “order” to place an order.",
      orderTrigger: "order",
      orderDescription: "Place an order",
      askItem: "What would you like to order?",
      askAddress: "Where should we deliver?",
      confirmation: "Order received: {item} → {address}. We will contact you to confirm.",
    },
  },
  de: {
    quiz: {
      startDescription: "Quiz starten",
      intro: "🧠 Quiz! Erste Frage:",
      correctHintTelegram: "Die richtige Antwort wird sofort markiert.",
      correctHintDiscord: "Markiere eine Option mit einer Reaktion 1️⃣–4️⃣.",
      continueHint: "Schreibe „mehr“, um fortzufahren.",
      nextTrigger: "mehr",
      nextDescription: "Nächste Frage",
      secondIntro: "Zweite Frage:",
      finalMessage: "Das war die letzte Frage. Schreibe /start, um neu zu beginnen.",
      questions: [
        {
          question: "Wie viel ist 7 × 8?",
          options: ["48", "54", "56", "64"],
          correct: 2,
          explanation: "7 × 8 = 56",
        },
        {
          question: "Welche Sprache läuft in Browsern?",
          options: ["Python", "JavaScript", "C++", "Java"],
          correct: 1,
          explanation: "JavaScript ist die Sprache der Browser.",
        },
      ],
    },
    support: {
      startDescription: "Gespräch starten",
      greeting:
        "Hallo! Wie kann ich helfen? Beschreiben Sie das Problem in einer Nachricht — ich speichere Ihre Anfrage.",
      askText: "Was ist passiert?",
      thanks:
        "Danke! Ihre Anfrage ist gespeichert. Schreiben Sie „Operator“, um mit einem Menschen zu sprechen.",
      operatorTrigger: "operator",
      operatorDescription: "Mit einem Operator sprechen",
      operatorMessage: "Ein Operator übernimmt das Gespräch in wenigen Minuten 🙌",
    },
    faq: {
      startDescription: "Liste der Fragen",
      intro:
        "❓ Häufige Fragen. Schreiben Sie eines der Wörter: „lieferung“, „zahlung“ oder „rückgabe“.",
      topics:
        "• lieferung — Lieferzeiten und Kosten\n• zahlung — Zahlungsmethoden\n• rückgabe — wie man eine Bestellung zurückschickt",
      deliveryTrigger: "lieferung",
      deliveryDescription: "Lieferzeiten",
      deliveryAnswer: "Wir liefern in 2–5 Werktagen. Kosten: 4 €, ab 50 € kostenlos.",
      paymentTrigger: "zahlung",
      paymentDescription: "Zahlungsmethoden",
      paymentAnswer: "Wir akzeptieren Karten, Überweisungen und Barzahlung bei Lieferung.",
      refundTrigger: "rückgabe",
      refundDescription: "Bestellung zurückschicken",
      refundAnswer:
        "Eine Bestellung kann innerhalb von 14 Tagen zurückgeschickt werden. Nennen Sie die Bestellnummer — ein Operator hilft.",
    },
    feedback: {
      startDescription: "Feedback geben",
      intro: "💬 Ihre Meinung zählt!",
      askText: "Was halten Sie von unserem Bot?",
      thanks: "Danke für das Feedback! Wir lesen es auf jeden Fall.",
    },
    orders: {
      startDescription: "Katalog und Bestellung",
      catalog: "🛍️ Katalog:\n• Kaffeebohnen — 12 €\n• Teeset — 9 €\n• Tasse — 6 €",
      orderHint: "Schreiben Sie „bestellen“, um eine Bestellung aufzugeben.",
      orderTrigger: "bestellen",
      orderDescription: "Bestellung aufgeben",
      askItem: "Was möchten Sie bestellen?",
      askAddress: "Wohin soll geliefert werden?",
      confirmation: "Bestellung angenommen: {item} → {address}. Wir melden uns zur Bestätigung.",
    },
  },
  es: {
    quiz: {
      startDescription: "Iniciar el cuestionario",
      intro: "🧠 ¡Cuestionario! Primera pregunta:",
      correctHintTelegram: "La respuesta correcta se resalta al instante.",
      correctHintDiscord: "Marca una opción con una reacción 1️⃣–4️⃣.",
      continueHint: "Escribe «más» para continuar.",
      nextTrigger: "más",
      nextDescription: "Siguiente pregunta",
      secondIntro: "Segunda pregunta:",
      finalMessage: "Era la última pregunta. Escribe /start para empezar de nuevo.",
      questions: [
        {
          question: "¿Cuánto es 7 × 8?",
          options: ["48", "54", "56", "64"],
          correct: 2,
          explanation: "7 × 8 = 56",
        },
        {
          question: "¿Qué lenguaje se ejecuta en los navegadores?",
          options: ["Python", "JavaScript", "C++", "Java"],
          correct: 1,
          explanation: "JavaScript es el lenguaje de los navegadores.",
        },
      ],
    },
    support: {
      startDescription: "Iniciar la conversación",
      greeting:
        "¡Hola! ¿En qué puedo ayudarte? Describe el problema en un mensaje — guardaré tu solicitud.",
      askText: "¿Qué ha pasado?",
      thanks:
        "¡Gracias! Tu solicitud está guardada. Escribe «operador» para hablar con una persona.",
      operatorTrigger: "operador",
      operatorDescription: "Hablar con un operador",
      operatorMessage: "Un operador se unirá en menos de 5 minutos 🙌",
    },
    faq: {
      startDescription: "Lista de preguntas",
      intro:
        "❓ Preguntas frecuentes. Escribe una de las palabras: «envío», «pago» o «devolución».",
      topics:
        "• envío — plazos y coste de la entrega\n• pago — métodos de pago\n• devolución — cómo devolver un pedido",
      deliveryTrigger: "envío",
      deliveryDescription: "Plazos de entrega",
      deliveryAnswer: "Entregamos en 2–5 días laborables. Coste: 4 €, gratis desde 50 €.",
      paymentTrigger: "pago",
      paymentDescription: "Métodos de pago",
      paymentAnswer: "Aceptamos tarjetas, transferencias y efectivo contra reembolso.",
      refundTrigger: "devolución",
      refundDescription: "Devolución del pedido",
      refundAnswer:
        "Puedes devolver un pedido en 14 días. Envía el número de pedido — un operador te ayudará.",
    },
    feedback: {
      startDescription: "Dejar comentario",
      intro: "💬 ¡Tu opinión es importante!",
      askText: "¿Qué opinas de nuestro bot?",
      thanks: "¡Gracias por el comentario! Lo leeremos sin falta.",
    },
    orders: {
      startDescription: "Catálogo y pedido",
      catalog: "🛍️ Catálogo:\n• Café en grano — 12 €\n• Set de té — 9 €\n• Taza — 6 €",
      orderHint: "Escribe «pedir» para hacer un pedido.",
      orderTrigger: "pedir",
      orderDescription: "Hacer un pedido",
      askItem: "¿Qué quieres pedir?",
      askAddress: "¿Dónde lo entregamos?",
      confirmation: "Pedido recibido: {item} → {address}. Te contactaremos para confirmarlo.",
    },
  },
  fr: {
    quiz: {
      startDescription: "Commencer le quiz",
      intro: "🧠 Quiz ! Première question :",
      correctHintTelegram: "La bonne réponse est mise en évidence immédiatement.",
      correctHintDiscord: "Marquez une option avec une réaction 1️⃣–4️⃣.",
      continueHint: "Écrivez « encore » pour continuer.",
      nextTrigger: "encore",
      nextDescription: "Question suivante",
      secondIntro: "Deuxième question :",
      finalMessage: "C'était la dernière question. Écrivez /start pour recommencer.",
      questions: [
        {
          question: "Combien font 7 × 8 ?",
          options: ["48", "54", "56", "64"],
          correct: 2,
          explanation: "7 × 8 = 56",
        },
        {
          question: "Quel langage s'exécute dans les navigateurs ?",
          options: ["Python", "JavaScript", "C++", "Java"],
          correct: 1,
          explanation: "JavaScript est le langage des navigateurs.",
        },
      ],
    },
    support: {
      startDescription: "Commencer la conversation",
      greeting:
        "Bonjour ! Comment puis-je vous aider ? Décrivez le problème en un message — je vais enregistrer votre demande.",
      askText: "Que s'est-il passé ?",
      thanks:
        "Merci ! Votre demande est enregistrée. Écrivez « opérateur » pour parler à une personne réelle.",
      operatorTrigger: "opérateur",
      operatorDescription: "Parler à un opérateur",
      operatorMessage: "Un opérateur rejoindra la conversation dans 5 minutes 🙌",
    },
    faq: {
      startDescription: "Liste des questions",
      intro:
        "❓ Questions fréquentes. Écrivez l'un des mots : « livraison », « paiement » ou « retour ».",
      topics:
        "• livraison — délais et frais\n• paiement — moyens de paiement\n• retour — comment retourner une commande",
      deliveryTrigger: "livraison",
      deliveryDescription: "Délais de livraison",
      deliveryAnswer: "Nous livrons en 2 à 5 jours ouvrés. Frais : 4 €, offerts à partir de 50 €.",
      paymentTrigger: "paiement",
      paymentDescription: "Moyens de paiement",
      paymentAnswer: "Nous acceptons les cartes, les virements et le paiement à la livraison.",
      refundTrigger: "retour",
      refundDescription: "Retour d'une commande",
      refundAnswer:
        "Vous pouvez retourner une commande sous 14 jours. Envoyez le numéro de commande — un opérateur vous aidera.",
    },
    feedback: {
      startDescription: "Laisser un avis",
      intro: "💬 Votre avis compte !",
      askText: "Que pensez-vous de notre bot ?",
      thanks: "Merci pour votre avis ! Nous le lirons sans faute.",
    },
    orders: {
      startDescription: "Catalogue et commande",
      catalog: "🛍️ Catalogue :\n• Café en grains — 12 €\n• Coffret de thé — 9 €\n• Mug — 6 €",
      orderHint: "Écrivez « commander » pour passer une commande.",
      orderTrigger: "commander",
      orderDescription: "Passer une commande",
      askItem: "Que souhaitez-vous commander ?",
      askAddress: "Où livrer ?",
      confirmation: "Commande reçue : {item} → {address}. Nous vous contacterons pour confirmer.",
    },
  },
  it: {
    quiz: {
      startDescription: "Inizia il quiz",
      intro: "🧠 Quiz! Prima domanda:",
      correctHintTelegram: "La risposta corretta viene evidenziata subito.",
      correctHintDiscord: "Segna un'opzione con una reazione 1️⃣–4️⃣.",
      continueHint: "Scrivi «ancora» per continuare.",
      nextTrigger: "ancora",
      nextDescription: "Domanda successiva",
      secondIntro: "Seconda domanda:",
      finalMessage: "Era l'ultima domanda. Scrivi /start per ricominciare.",
      questions: [
        {
          question: "Quanto fa 7 × 8?",
          options: ["48", "54", "56", "64"],
          correct: 2,
          explanation: "7 × 8 = 56",
        },
        {
          question: "Quale linguaggio viene eseguito nei browser?",
          options: ["Python", "JavaScript", "C++", "Java"],
          correct: 1,
          explanation: "JavaScript è il linguaggio dei browser.",
        },
      ],
    },
    support: {
      startDescription: "Inizia la conversazione",
      greeting:
        "Ciao! Come posso aiutarti? Descrivi il problema in un messaggio — salverò la tua richiesta.",
      askText: "Cosa è successo?",
      thanks: "Grazie! La richiesta è salvata. Scrivi «operatore» per parlare con una persona.",
      operatorTrigger: "operatore",
      operatorDescription: "Parla con un operatore",
      operatorMessage: "Un operatore si unirà entro 5 minuti 🙌",
    },
    faq: {
      startDescription: "Elenco delle domande",
      intro: "❓ Domande frequenti. Scrivi una delle parole: «consegna», «pagamento» o «reso».",
      topics:
        "• consegna — tempi e costi\n• pagamento — metodi di pagamento\n• reso — come restituire un ordine",
      deliveryTrigger: "consegna",
      deliveryDescription: "Tempi di consegna",
      deliveryAnswer: "Consegniamo in 2–5 giorni lavorativi. Costo: 4 €, gratis da 50 €.",
      paymentTrigger: "pagamento",
      paymentDescription: "Metodi di pagamento",
      paymentAnswer: "Accettiamo carte, bonifici e contanti alla consegna.",
      refundTrigger: "reso",
      refundDescription: "Reso dell'ordine",
      refundAnswer:
        "Puoi restituire un ordine entro 14 giorni. Invia il numero d'ordine — un operatore ti aiuterà.",
    },
    feedback: {
      startDescription: "Lascia un parere",
      intro: "💬 La tua opinione conta!",
      askText: "Cosa pensi del nostro bot?",
      thanks: "Grazie per il parere! Lo leggeremo di sicuro.",
    },
    orders: {
      startDescription: "Catalogo e ordine",
      catalog: "🛍️ Catalogo:\n• Caffè in grani — 12 €\n• Set da tè — 9 €\n• Tazza — 6 €",
      orderHint: "Scrivi «ordinare» per effettuare un ordine.",
      orderTrigger: "ordinare",
      orderDescription: "Effettua un ordine",
      askItem: "Cosa vuoi ordinare?",
      askAddress: "Dove consegniamo?",
      confirmation: "Ordine ricevuto: {item} → {address}. Ti contatteremo per confermare.",
    },
  },
  pt: {
    quiz: {
      startDescription: "Começar o quiz",
      intro: "🧠 Quiz! Primeira pergunta:",
      correctHintTelegram: "A resposta correta é destacada na hora.",
      correctHintDiscord: "Marque uma opção com uma reação 1️⃣–4️⃣.",
      continueHint: "Escreva «mais» para continuar.",
      nextTrigger: "mais",
      nextDescription: "Próxima pergunta",
      secondIntro: "Segunda pergunta:",
      finalMessage: "Foi a última pergunta. Escreva /start para começar de novo.",
      questions: [
        {
          question: "Quanto é 7 × 8?",
          options: ["48", "54", "56", "64"],
          correct: 2,
          explanation: "7 × 8 = 56",
        },
        {
          question: "Qual linguagem roda nos navegadores?",
          options: ["Python", "JavaScript", "C++", "Java"],
          correct: 1,
          explanation: "JavaScript é a linguagem dos navegadores.",
        },
      ],
    },
    support: {
      startDescription: "Iniciar a conversa",
      greeting:
        "Olá! Como posso ajudar? Descreva o problema numa mensagem — vou guardar o seu pedido.",
      askText: "O que aconteceu?",
      thanks: "Obrigado! O pedido foi guardado. Escreva «operador» para falar com uma pessoa real.",
      operatorTrigger: "operador",
      operatorDescription: "Falar com um operador",
      operatorMessage: "Um operador entrará na conversa em até 5 minutos 🙌",
    },
    faq: {
      startDescription: "Lista de perguntas",
      intro:
        "❓ Perguntas frequentes. Escreva uma das palavras: «entrega», «pagamento» ou «devolução».",
      topics:
        "• entrega — prazos e custos\n• pagamento — formas de pagamento\n• devolução — como devolver um pedido",
      deliveryTrigger: "entrega",
      deliveryDescription: "Prazos de entrega",
      deliveryAnswer: "Entregamos em 2–5 dias úteis. Custo: 4 €, grátis a partir de 50 €.",
      paymentTrigger: "pagamento",
      paymentDescription: "Formas de pagamento",
      paymentAnswer: "Aceitamos cartões, transferências e pagamento na entrega.",
      refundTrigger: "devolução",
      refundDescription: "Devolução do pedido",
      refundAnswer:
        "Pode devolver um pedido em até 14 dias. Envie o número do pedido — um operador ajudará.",
    },
    feedback: {
      startDescription: "Deixar comentário",
      intro: "💬 A sua opinião é importante!",
      askText: "O que acha do nosso bot?",
      thanks: "Obrigado pelo comentário! Vamos ler com certeza.",
    },
    orders: {
      startDescription: "Catálogo e pedido",
      catalog: "🛍️ Catálogo:\n• Café em grão — 12 €\n• Conjunto de chá — 9 €\n• Caneca — 6 €",
      orderHint: "Escreva «encomendar» para fazer um pedido.",
      orderTrigger: "encomendar",
      orderDescription: "Fazer um pedido",
      askItem: "O que gostaria de encomendar?",
      askAddress: "Onde entregamos?",
      confirmation: "Pedido recebido: {item} → {address}. Entraremos em contacto para confirmar.",
    },
  },
  uk: {
    quiz: {
      startDescription: "Почати вікторину",
      intro: "🧠 Вікторина! Перше питання:",
      correctHintTelegram: "Правильна відповідь підсвітиться одразу.",
      correctHintDiscord: "Позначте варіант реакцією 1️⃣–4️⃣.",
      continueHint: "Напишіть «ще», щоб продовжити.",
      nextTrigger: "ще",
      nextDescription: "Наступне питання",
      secondIntro: "Друге питання:",
      finalMessage: "Це було останнє питання. Напишіть /start, щоб почати знову.",
      questions: [
        {
          question: "Скільки буде 7 × 8?",
          options: ["48", "54", "56", "64"],
          correct: 2,
          explanation: "7 × 8 = 56",
        },
        {
          question: "Яка мова виконується в браузерах?",
          options: ["Python", "JavaScript", "C++", "Java"],
          correct: 1,
          explanation: "JavaScript — мова браузерів.",
        },
      ],
    },
    support: {
      startDescription: "Почати діалог",
      greeting:
        "Вітаю! Чим можу допомогти? Опишіть проблему одним повідомленням — я збережу звернення.",
      askText: "Що у вас сталося?",
      thanks: "Дякую! Звернення збережено. Напишіть «оператор», щоб зв'язатися з живою людиною.",
      operatorTrigger: "оператор",
      operatorDescription: "Зв'язатися з оператором",
      operatorMessage: "Оператор долучиться до діалогу протягом 5 хвилин 🙌",
    },
    faq: {
      startDescription: "Список питань",
      intro: "❓ Часті питання. Напишіть одне зі слів: «доставка», «оплата» або «повернення».",
      topics:
        "• доставка — терміни та вартість\n• оплата — способи оплати\n• повернення — як повернути замовлення",
      deliveryTrigger: "доставка",
      deliveryDescription: "Терміни доставки",
      deliveryAnswer: "Доставляємо за 2–5 робочих днів. Вартість — 120 ₴, безкоштовно від 1500 ₴.",
      paymentTrigger: "оплата",
      paymentDescription: "Способи оплати",
      paymentAnswer: "Приймаємо картки, перекази та готівку при отриманні.",
      refundTrigger: "повернення",
      refundDescription: "Повернення замовлення",
      refundAnswer:
        "Повернути замовлення можна протягом 14 днів. Напишіть номер замовлення — оператор допоможе.",
    },
    feedback: {
      startDescription: "Залишити відгук",
      intro: "💬 Ваша думка важлива!",
      askText: "Що ви думаєте про нашого бота?",
      thanks: "Дякую за відгук! Ми обов'язково його прочитаємо.",
    },
    orders: {
      startDescription: "Каталог і замовлення",
      catalog: "🛍️ Каталог:\n• Кава в зернах — 400 ₴\n• Чайний набір — 300 ₴\n• Кухоль — 180 ₴",
      orderHint: "Напишіть «замовити», щоб оформити замовлення.",
      orderTrigger: "замовити",
      orderDescription: "Оформити замовлення",
      askItem: "Що бажаєте замовити?",
      askAddress: "Куди доставити?",
      confirmation:
        "Замовлення прийнято: {item} → {address}. Ми зв'яжемося з вами для підтвердження.",
    },
  },
  be: {
    quiz: {
      startDescription: "Пачаць віктарыну",
      intro: "🧠 Віктарына! Першае пытанне:",
      correctHintTelegram: "Правільны адказ падсвеціцца адразу.",
      correctHintDiscord: "Адзначце варыянт рэакцыяй 1️⃣–4️⃣.",
      continueHint: "Напішыце «яшчэ», каб працягнуць.",
      nextTrigger: "яшчэ",
      nextDescription: "Наступнае пытанне",
      secondIntro: "Другое пытанне:",
      finalMessage: "Гэта было апошняе пытанне. Напішыце /start, каб пачаць зноў.",
      questions: [
        {
          question: "Колькі будзе 7 × 8?",
          options: ["48", "54", "56", "64"],
          correct: 2,
          explanation: "7 × 8 = 56",
        },
        {
          question: "Якая мова выконваецца ў браўзерах?",
          options: ["Python", "JavaScript", "C++", "Java"],
          correct: 1,
          explanation: "JavaScript — мова браўзераў.",
        },
      ],
    },
    support: {
      startDescription: "Пачаць дыялог",
      greeting:
        "Вітаю! Чым магу дапамагчы? Апішыце праблему адным паведамленнем — я захаваю зварот.",
      askText: "Што ў вас здарылася?",
      thanks: "Дзякуй! Зварот захаваны. Напішыце «аператар», каб звязацца з жывым чалавекам.",
      operatorTrigger: "аператар",
      operatorDescription: "Звязацца з аператарам",
      operatorMessage: "Аператар далучыцца да дыялогу на працягу 5 хвілін 🙌",
    },
    faq: {
      startDescription: "Спіс пытанняў",
      intro: "❓ Частыя пытанні. Напішыце адно з слоў: «дастаўка», «аплата» або «вяртанне».",
      topics:
        "• дастаўка — тэрміны і кошт\n• аплата — спосабы аплаты\n• вяртанне — як вярнуць замову",
      deliveryTrigger: "дастаўка",
      deliveryDescription: "Тэрміны дастаўкі",
      deliveryAnswer: "Дастаўляем за 2–5 працоўных дзён. Кошт — 4 Br, бясплатна ад 50 Br.",
      paymentTrigger: "аплата",
      paymentDescription: "Спосабы аплаты",
      paymentAnswer: "Прымаем карткі, пераклады і наяўныя пры атрыманні.",
      refundTrigger: "вяртанне",
      refundDescription: "Вяртанне замовы",
      refundAnswer:
        "Вярнуць замову можна на працягу 14 дзён. Напішыце нумар замовы — аператар дапаможа.",
    },
    feedback: {
      startDescription: "Пакінуць водгук",
      intro: "💬 Нам важна ваша думка!",
      askText: "Што вы думаеце пра нашага бота?",
      thanks: "Дзякуй за водгук! Мы абавязкова яго прачытаем.",
    },
    orders: {
      startDescription: "Каталог і замова",
      catalog: "🛍️ Каталог:\n• Кава ў зернях — 12 Br\n• Чайны набор — 9 Br\n• Куфаль — 6 Br",
      orderHint: "Напішыце «замовіць», каб аформіць замову.",
      orderTrigger: "замовіць",
      orderDescription: "Аформіць замову",
      askItem: "Што жадаеце замовіць?",
      askAddress: "Куды даставіць?",
      confirmation: "Замова прынята: {item} → {address}. Мы звяжамся з вамі для пацверджання.",
    },
  },
  zh: {
    quiz: {
      startDescription: "开始测验",
      intro: "🧠 测验开始！第一题：",
      correctHintTelegram: "正确答案会立即高亮显示。",
      correctHintDiscord: "用 1️⃣–4️⃣ 反应标记一个选项。",
      continueHint: "输入“继续”进入下一题。",
      nextTrigger: "继续",
      nextDescription: "下一题",
      secondIntro: "第二题：",
      finalMessage: "这是最后一题。输入 /start 重新开始。",
      questions: [
        {
          question: "7 × 8 等于多少？",
          options: ["48", "54", "56", "64"],
          correct: 2,
          explanation: "7 × 8 = 56",
        },
        {
          question: "哪种语言在浏览器中运行？",
          options: ["Python", "JavaScript", "C++", "Java"],
          correct: 1,
          explanation: "JavaScript 是浏览器使用的语言。",
        },
      ],
    },
    support: {
      startDescription: "开始对话",
      greeting: "您好！有什么可以帮您？请用一条消息描述问题，我会保存您的请求。",
      askText: "发生了什么事？",
      thanks: "谢谢！您的请求已保存。输入“客服”即可联系真人。",
      operatorTrigger: "客服",
      operatorDescription: "联系客服",
      operatorMessage: "客服将在 5 分钟内加入对话 🙌",
    },
    faq: {
      startDescription: "问题列表",
      intro: "❓ 常见问题。请输入以下词语之一：“配送”、“付款”或“退货”。",
      topics: "• 配送 — 时效与费用\n• 付款 — 支付方式\n• 退货 — 如何退回订单",
      deliveryTrigger: "配送",
      deliveryDescription: "配送时效",
      deliveryAnswer: "我们在 2–5 个工作日内送达。费用 30 元，满 300 元包邮。",
      paymentTrigger: "付款",
      paymentDescription: "支付方式",
      paymentAnswer: "我们支持银行卡、转账和货到付款。",
      refundTrigger: "退货",
      refundDescription: "订单退货",
      refundAnswer: "可在 14 天内退货。请发送订单号，客服会协助您。",
    },
    feedback: {
      startDescription: "留下评价",
      intro: "💬 您的意见很重要！",
      askText: "您觉得我们的机器人怎么样？",
      thanks: "感谢您的评价！我们一定会认真阅读。",
    },
    orders: {
      startDescription: "商品目录与下单",
      catalog: "🛍️ 商品目录：\n• 咖啡豆 — 88 元\n• 茶具套装 — 65 元\n• 马克杯 — 40 元",
      orderHint: "输入“下单”即可创建订单。",
      orderTrigger: "下单",
      orderDescription: "创建订单",
      askItem: "您想订购什么？",
      askAddress: "送到哪里？",
      confirmation: "订单已接收：{item} → {address}。我们会联系您确认。",
    },
  },
  ja: {
    quiz: {
      startDescription: "クイズを開始",
      intro: "🧠 クイズ！第1問：",
      correctHintTelegram: "正解はすぐに強調表示されます。",
      correctHintDiscord: "1️⃣〜4️⃣ のリアクションで選択肢を選んでください。",
      continueHint: "続けるには「次へ」と入力してください。",
      nextTrigger: "次へ",
      nextDescription: "次の問題",
      secondIntro: "第2問：",
      finalMessage: "これが最後の問題です。/start で最初からやり直せます。",
      questions: [
        {
          question: "7 × 8 はいくつ？",
          options: ["48", "54", "56", "64"],
          correct: 2,
          explanation: "7 × 8 = 56",
        },
        {
          question: "ブラウザで動く言語はどれ？",
          options: ["Python", "JavaScript", "C++", "Java"],
          correct: 1,
          explanation: "JavaScript はブラウザの言語です。",
        },
      ],
    },
    support: {
      startDescription: "会話を開始",
      greeting:
        "こんにちは！どのようなご用件でしょうか？問題を1通でお知らせください。お問い合わせを保存します。",
      askText: "何が起きましたか？",
      thanks:
        "ありがとうございます！お問い合わせを保存しました。「オペレーター」と入力すると担当者につながります。",
      operatorTrigger: "オペレーター",
      operatorDescription: "オペレーターに相談",
      operatorMessage: "オペレーターが5分以内に参加します 🙌",
    },
    faq: {
      startDescription: "質問一覧",
      intro: "❓ よくある質問です。「配送」「支払い」「返品」のいずれかを入力してください。",
      topics: "• 配送 — 日数と料金\n• 支払い — 支払い方法\n• 返品 — 注文の返し方",
      deliveryTrigger: "配送",
      deliveryDescription: "配送日数",
      deliveryAnswer: "2〜5営業日でお届けします。料金は400円、5,000円以上は無料です。",
      paymentTrigger: "支払い",
      paymentDescription: "支払い方法",
      paymentAnswer: "カード、振込、代金引換に対応しています。",
      refundTrigger: "返品",
      refundDescription: "注文の返品",
      refundAnswer:
        "14日以内であれば返品できます。注文番号をお知らせください。オペレーターが対応します。",
    },
    feedback: {
      startDescription: "フィードバックを送る",
      intro: "💬 ご意見をお聞かせください！",
      askText: "このボットをどう思いますか？",
      thanks: "フィードバックありがとうございます！必ず拝読します。",
    },
    orders: {
      startDescription: "カタログと注文",
      catalog: "🛍️ カタログ：\n• コーヒー豆 — 1,200円\n• 茶器セット — 900円\n• マグカップ — 600円",
      orderHint: "「注文」と入力すると注文できます。",
      orderTrigger: "注文",
      orderDescription: "注文する",
      askItem: "何をご注文ですか？",
      askAddress: "お届け先はどこですか？",
      confirmation: "注文を受け付けました：{item} → {address}。確認のためご連絡します。",
    },
  },
  ko: {
    quiz: {
      startDescription: "퀴즈 시작",
      intro: "🧠 퀴즈! 첫 번째 질문:",
      correctHintTelegram: "정답은 바로 표시됩니다.",
      correctHintDiscord: "1️⃣–4️⃣ 반응으로 답을 선택하세요.",
      continueHint: "계속하려면 «다음»이라고 입력하세요.",
      nextTrigger: "다음",
      nextDescription: "다음 질문",
      secondIntro: "두 번째 질문:",
      finalMessage: "마지막 질문이었습니다. /start를 입력하면 다시 시작합니다.",
      questions: [
        {
          question: "7 × 8은 얼마일까요?",
          options: ["48", "54", "56", "64"],
          correct: 2,
          explanation: "7 × 8 = 56",
        },
        {
          question: "브라우저에서 실행되는 언어는?",
          options: ["Python", "JavaScript", "C++", "Java"],
          correct: 1,
          explanation: "JavaScript는 브라우저의 언어입니다.",
        },
      ],
    },
    support: {
      startDescription: "대화 시작",
      greeting:
        "안녕하세요! 무엇을 도와드릴까요? 문제를 한 메시지로 설명해 주시면 문의를 저장하겠습니다.",
      askText: "무슨 일이 있었나요?",
      thanks: "감사합니다! 문의가 저장되었습니다. «상담원»이라고 입력하면 사람과 연결됩니다.",
      operatorTrigger: "상담원",
      operatorDescription: "상담원과 대화",
      operatorMessage: "상담원이 5분 안에 대화에 참여합니다 🙌",
    },
    faq: {
      startDescription: "질문 목록",
      intro: "❓ 자주 묻는 질문입니다. «배송», «결제», «반품» 중 하나를 입력하세요.",
      topics: "• 배송 — 기간과 비용\n• 결제 — 결제 방법\n• 반품 — 주문 반품 방법",
      deliveryTrigger: "배송",
      deliveryDescription: "배송 기간",
      deliveryAnswer:
        "영업일 기준 2–5일 내에 배송합니다. 비용은 3,000원이며 30,000원 이상은 무료입니다.",
      paymentTrigger: "결제",
      paymentDescription: "결제 방법",
      paymentAnswer: "카드, 계좌이체, 착불을 지원합니다.",
      refundTrigger: "반품",
      refundDescription: "주문 반품",
      refundAnswer:
        "14일 이내에 반품할 수 있습니다. 주문 번호를 보내 주시면 상담원이 도와드립니다.",
    },
    feedback: {
      startDescription: "의견 남기기",
      intro: "💬 여러분의 의견이 중요합니다!",
      askText: "저희 봇에 대해 어떻게 생각하시나요?",
      thanks: "의견 감사합니다! 반드시 읽어 보겠습니다.",
    },
    orders: {
      startDescription: "카탈로그와 주문",
      catalog: "🛍️ 카탈로그:\n• 원두 — 12,000원\n• 티 세트 — 9,000원\n• 머그컵 — 6,000원",
      orderHint: "«주문»이라고 입력하면 주문할 수 있습니다.",
      orderTrigger: "주문",
      orderDescription: "주문하기",
      askItem: "무엇을 주문하시겠어요?",
      askAddress: "어디로 배송할까요?",
      confirmation: "주문이 접수되었습니다: {item} → {address}. 확인을 위해 연락드리겠습니다.",
    },
  },
  hi: {
    quiz: {
      startDescription: "क्विज़ शुरू करें",
      intro: "🧠 क्विज़! पहला सवाल:",
      correctHintTelegram: "सही जवाब तुरंत हाइलाइट हो जाता है।",
      correctHintDiscord: "1️⃣–4️⃣ रिएक्शन से एक विकल्प चुनें।",
      continueHint: "आगे बढ़ने के लिए «अगला» लिखें।",
      nextTrigger: "अगला",
      nextDescription: "अगला सवाल",
      secondIntro: "दूसरा सवाल:",
      finalMessage: "यह आख़िरी सवाल था। फिर से शुरू करने के लिए /start लिखें।",
      questions: [
        {
          question: "7 × 8 कितना होता है?",
          options: ["48", "54", "56", "64"],
          correct: 2,
          explanation: "7 × 8 = 56",
        },
        {
          question: "ब्राउज़र में कौन-सी भाषा चलती है?",
          options: ["Python", "JavaScript", "C++", "Java"],
          correct: 1,
          explanation: "JavaScript ब्राउज़र की भाषा है।",
        },
      ],
    },
    support: {
      startDescription: "बातचीत शुरू करें",
      greeting:
        "नमस्ते! मैं कैसे मदद कर सकता हूँ? अपनी समस्या एक संदेश में बताएँ — मैं आपका अनुरोध सहेज लूँगा।",
      askText: "क्या हुआ?",
      thanks: "धन्यवाद! आपका अनुरोध सहेज लिया गया। किसी इंसान से बात करने के लिए «ऑपरेटर» लिखें।",
      operatorTrigger: "ऑपरेटर",
      operatorDescription: "ऑपरेटर से बात करें",
      operatorMessage: "एक ऑपरेटर 5 मिनट में बातचीत में शामिल होगा 🙌",
    },
    faq: {
      startDescription: "सवालों की सूची",
      intro:
        "❓ अक्सर पूछे जाने वाले सवाल। इनमें से एक शब्द लिखें: «डिलीवरी», «भुगतान» या «वापसी»।",
      topics: "• डिलीवरी — समय और शुल्क\n• भुगतान — भुगतान के तरीके\n• वापसी — ऑर्डर कैसे लौटाएँ",
      deliveryTrigger: "डिलीवरी",
      deliveryDescription: "डिलीवरी का समय",
      deliveryAnswer: "हम 2–5 कार्यदिवसों में डिलीवरी करते हैं। शुल्क ₹500, ₹5,000 से ऊपर मुफ़्त।",
      paymentTrigger: "भुगतान",
      paymentDescription: "भुगतान के तरीके",
      paymentAnswer: "हम कार्ड, बैंक ट्रांसफ़र और डिलीवरी पर नकद स्वीकार करते हैं।",
      refundTrigger: "वापसी",
      refundDescription: "ऑर्डर की वापसी",
      refundAnswer: "ऑर्डर 14 दिनों में लौटाया जा सकता है। ऑर्डर नंबर भेजें — ऑपरेटर मदद करेगा।",
    },
    feedback: {
      startDescription: "प्रतिक्रिया दें",
      intro: "💬 आपकी राय महत्वपूर्ण है!",
      askText: "हमारे बॉट के बारे में आप क्या सोचते हैं?",
      thanks: "प्रतिक्रिया के लिए धन्यवाद! हम इसे ज़रूर पढ़ेंगे।",
    },
    orders: {
      startDescription: "कैटलॉग और ऑर्डर",
      catalog: "🛍️ कैटलॉग:\n• कॉफ़ी बीन्स — ₹900\n• चाय सेट — ₹650\n• मग — ₹400",
      orderHint: "ऑर्डर करने के लिए «ऑर्डर» लिखें।",
      orderTrigger: "ऑर्डर",
      orderDescription: "ऑर्डर करें",
      askItem: "आप क्या ऑर्डर करना चाहते हैं?",
      askAddress: "कहाँ डिलीवरी करें?",
      confirmation: "ऑर्डर प्राप्त हुआ: {item} → {address}। पुष्टि के लिए हम संपर्क करेंगे।",
    },
  },
  tr: {
    quiz: {
      startDescription: "Sınavı başlat",
      intro: "🧠 Sınav! İlk soru:",
      correctHintTelegram: "Doğru cevap hemen vurgulanır.",
      correctHintDiscord: "Bir seçeneği 1️⃣–4️⃣ tepkisiyle işaretleyin.",
      continueHint: "Devam etmek için «daha» yazın.",
      nextTrigger: "daha",
      nextDescription: "Sonraki soru",
      secondIntro: "İkinci soru:",
      finalMessage: "Son soruydu. Baştan başlamak için /start yazın.",
      questions: [
        {
          question: "7 × 8 kaç eder?",
          options: ["48", "54", "56", "64"],
          correct: 2,
          explanation: "7 × 8 = 56",
        },
        {
          question: "Tarayıcılarda hangi dil çalışır?",
          options: ["Python", "JavaScript", "C++", "Java"],
          correct: 1,
          explanation: "JavaScript tarayıcıların dilidir.",
        },
      ],
    },
    support: {
      startDescription: "Görüşmeyi başlat",
      greeting:
        "Merhaba! Nasıl yardımcı olabilirim? Sorunu tek mesajla anlatın — talebinizi kaydedeyim.",
      askText: "Ne oldu?",
      thanks:
        "Teşekkürler! Talebiniz kaydedildi. Gerçek bir kişiyle görüşmek için «operatör» yazın.",
      operatorTrigger: "operatör",
      operatorDescription: "Operatörle görüş",
      operatorMessage: "Bir operatör 5 dakika içinde görüşmeye katılacak 🙌",
    },
    faq: {
      startDescription: "Soru listesi",
      intro:
        "❓ Sık sorulan sorular. Şu kelimelerden birini yazın: «teslimat», «ödeme» veya «iade».",
      topics:
        "• teslimat — süre ve ücret\n• ödeme — ödeme yöntemleri\n• iade — sipariş nasıl iade edilir",
      deliveryTrigger: "teslimat",
      deliveryDescription: "Teslimat süresi",
      deliveryAnswer: "2–5 iş günü içinde teslim ediyoruz. Ücret 80 ₺, 800 ₺ üzeri ücretsiz.",
      paymentTrigger: "ödeme",
      paymentDescription: "Ödeme yöntemleri",
      paymentAnswer: "Kart, havale ve kapıda ödeme kabul ediyoruz.",
      refundTrigger: "iade",
      refundDescription: "Sipariş iadesi",
      refundAnswer:
        "Siparişi 14 gün içinde iade edebilirsiniz. Sipariş numarasını yazın — operatör yardımcı olacak.",
    },
    feedback: {
      startDescription: "Geri bildirim bırak",
      intro: "💬 Görüşünüz bizim için önemli!",
      askText: "Botumuz hakkında ne düşünüyorsunuz?",
      thanks: "Geri bildiriminiz için teşekkürler! Mutlaka okuyacağız.",
    },
    orders: {
      startDescription: "Katalog ve sipariş",
      catalog: "🛍️ Katalog:\n• Çekirdek kahve — 350 ₺\n• Çay seti — 280 ₺\n• Kupa — 180 ₺",
      orderHint: "Sipariş vermek için «sipariş» yazın.",
      orderTrigger: "sipariş",
      orderDescription: "Sipariş ver",
      askItem: "Ne sipariş etmek istersiniz?",
      askAddress: "Nereye teslim edelim?",
      confirmation: "Sipariş alındı: {item} → {address}. Onay için sizinle iletişime geçeceğiz.",
    },
  },
  pl: {
    quiz: {
      startDescription: "Rozpocznij quiz",
      intro: "🧠 Quiz! Pierwsze pytanie:",
      correctHintTelegram: "Poprawna odpowiedź zostanie od razu podświetlona.",
      correctHintDiscord: "Oznacz opcję reakcją 1️⃣–4️⃣.",
      continueHint: "Napisz „dalej”, aby kontynuować.",
      nextTrigger: "dalej",
      nextDescription: "Następne pytanie",
      secondIntro: "Drugie pytanie:",
      finalMessage: "To było ostatnie pytanie. Napisz /start, aby zacząć od nowa.",
      questions: [
        {
          question: "Ile to 7 × 8?",
          options: ["48", "54", "56", "64"],
          correct: 2,
          explanation: "7 × 8 = 56",
        },
        {
          question: "Który język działa w przeglądarkach?",
          options: ["Python", "JavaScript", "C++", "Java"],
          correct: 1,
          explanation: "JavaScript to język przeglądarek.",
        },
      ],
    },
    support: {
      startDescription: "Rozpocznij rozmowę",
      greeting:
        "Dzień dobry! W czym mogę pomóc? Opisz problem w jednej wiadomości — zapiszę zgłoszenie.",
      askText: "Co się stało?",
      thanks:
        "Dziękuję! Zgłoszenie zostało zapisane. Napisz „operator”, aby porozmawiać z człowiekiem.",
      operatorTrigger: "operator",
      operatorDescription: "Porozmawiaj z operatorem",
      operatorMessage: "Operator dołączy do rozmowy w ciągu 5 minut 🙌",
    },
    faq: {
      startDescription: "Lista pytań",
      intro: "❓ Najczęstsze pytania. Napisz jedno ze słów: „dostawa”, „płatność” lub „zwrot”.",
      topics:
        "• dostawa — czas i koszt\n• płatność — metody płatności\n• zwrot — jak zwrócić zamówienie",
      deliveryTrigger: "dostawa",
      deliveryDescription: "Czas dostawy",
      deliveryAnswer: "Dostarczamy w 2–5 dni roboczych. Koszt 15 zł, bezpłatnie od 200 zł.",
      paymentTrigger: "płatność",
      paymentDescription: "Metody płatności",
      paymentAnswer: "Przyjmujemy karty, przelewy i płatność przy odbiorze.",
      refundTrigger: "zwrot",
      refundDescription: "Zwrot zamówienia",
      refundAnswer:
        "Zamówienie można zwrócić w ciągu 14 dni. Napisz numer zamówienia — operator pomoże.",
    },
    feedback: {
      startDescription: "Zostaw opinię",
      intro: "💬 Twoja opinia jest ważna!",
      askText: "Co myślisz o naszym bocie?",
      thanks: "Dziękujemy za opinię! Na pewno ją przeczytamy.",
    },
    orders: {
      startDescription: "Katalog i zamówienie",
      catalog: "🛍️ Katalog:\n• Kawa ziarnista — 45 zł\n• Zestaw herbat — 35 zł\n• Kubek — 20 zł",
      orderHint: "Napisz „zamów”, aby złożyć zamówienie.",
      orderTrigger: "zamów",
      orderDescription: "Złóż zamówienie",
      askItem: "Co chcesz zamówić?",
      askAddress: "Dokąd dostarczyć?",
      confirmation: "Zamówienie przyjęte: {item} → {address}. Skontaktujemy się, aby potwierdzić.",
    },
  },
};

/** Locale content with an English fallback for unsupported/unknown locale values. */
export function templateCopy(locale: Locale | string | null | undefined): TemplateCopy {
  return (locale && TEMPLATE_COPY[locale as Locale]) || TEMPLATE_COPY.en;
}
