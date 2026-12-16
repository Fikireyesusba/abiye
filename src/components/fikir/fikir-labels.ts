/** Texts of the Fikir chat window (English / Amharic). {name} = the assistant's name. */
export const FIKIR_LABELS = {
  en: {
    open: "Ask {name}", minimize: "Minimize", restart: "New conversation", placeholder: "Type your question…", send: "Send",
    suggested: "Try asking:", readMore: "Read the full article", related: "Related articles", source: "From our knowledge base",
    helpful: "Helpful", notHelpful: "Not helpful", thanksFeedback: "Thanks for your feedback!",
    sendTicket: "Send to our team", ticketReview: "Check and edit before sending:", ticketTitle: "Title", ticketDetails: "Details",
    ticketSubmit: "Send ticket", cancel: "Cancel", ticketSent: "Ticket {number} sent. Our team will answer you there.", openTicket: "Open the ticket",
    browse: "Browse the knowledge base", you: "You", transcript: "My conversation with {name}:", thinking: "{name} is looking…",
    restartConfirm: "Start a new conversation?",
    error: {
      login: "Please sign in again.", off: "{name} is not available right now.", rate: "Too many questions at once. Please wait a moment.",
      daily: "You reached today's limit of questions. Please try again tomorrow.", invalid: "Something went wrong. Please try again.",
      ticket: "The ticket could not be sent. Please try again in a moment.", order: "Order not found.",
    },
  },
  am: {
    open: "{name}ን ይጠይቁ", minimize: "አሳንስ", restart: "አዲስ ውይይት", placeholder: "ጥያቄዎን ይጻፉ…", send: "ላክ",
    suggested: "ለምሳሌ ይጠይቁ፦", readMore: "ሙሉውን ጽሑፍ ያንብቡ", related: "ተዛማጅ ጽሑፎች", source: "ከእውቀት ማዕከላችን",
    helpful: "ጠቃሚ ነው", notHelpful: "ጠቃሚ አይደለም", thanksFeedback: "ስለ አስተያየትዎ እናመሰግናለን!",
    sendTicket: "ለቡድናችን ላክ", ticketReview: "ከመላክዎ በፊት ያረጋግጡ እና ያስተካክሉ፦", ticketTitle: "ርዕስ", ticketDetails: "ዝርዝር",
    ticketSubmit: "ቲኬቱን ላክ", cancel: "ሰርዝ", ticketSent: "ቲኬት {number} ተልኳል። ቡድናችን እዚያ ይመልስልዎታል።", openTicket: "ቲኬቱን ክፈት",
    browse: "የእውቀት ማዕከሉን ይመልከቱ", you: "እርስዎ", transcript: "ከ{name} ጋር ያደረግሁት ውይይት፦", thinking: "{name} እየፈለገ ነው…",
    restartConfirm: "አዲስ ውይይት ይጀምሩ?",
    error: {
      login: "እባክዎ እንደገና ይግቡ።", off: "{name} አሁን አይገኝም።", rate: "በአንድ ጊዜ በጣም ብዙ ጥያቄዎች። እባክዎ ትንሽ ይጠብቁ።",
      daily: "የዛሬውን የጥያቄ ገደብ ደርሰዋል። እባክዎ ነገ እንደገና ይሞክሩ።", invalid: "የሆነ ችግር ተፈጥሯል። እባክዎ እንደገና ይሞክሩ።",
      ticket: "ቲኬቱን መላክ አልተቻለም። እባክዎ ትንሽ ቆይተው እንደገና ይሞክሩ።", order: "ትዕዛዙ አልተገኘም።",
    },
  },
} as const;
export type FikirLabels = (typeof FIKIR_LABELS)["en"] | (typeof FIKIR_LABELS)["am"];
