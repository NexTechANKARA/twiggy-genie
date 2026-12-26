// Which language to answer in. Left to itself, the model drifts into Hinglish for English messages.
const HINGLISH = new Set(
  (
    "haan haa nahi nahin mat kuch koi khana khaana khane chahiye chahie mangwa mangao mangwao karo kardo kar kya hai hain " +
    "mujhe mera meri mere hum bhai yaar aur ya ke ki ka ko se wala wali teekha tikha meetha halka sasta kam zyada jyada andar " +
    "bina moongfali doodh anda jhinga theek thik accha acha jaldi abhi bhook bhookh lagi raha rahi dikhao batao batiye btao naam puri list aapke tumhare kab konsa kaunsa milega mil ruko wahi ek teen chaar paanch"
  ).split(" "),
);

/** "Menu batao", "show me the list": they want to see something, so Genie must look it up and not answer from memory. */
export const wantsToSee = (text: string) => /\b(menu|list|naam|names|options|batao|dikhao|show)\b/i.test(text);

/** A question about the food, not a request for it. "Kya hai" and "what desserts do you have" are questions. */
export const isQuestion = (text: string) =>
  // Voice sometimes gives Hindi speech in Hindi or Urdu letters.
  wantsToSee(text) || /[?؟]|क्या|कौन|कितन|मेन्यू|मेनू|बताओ|दिखाओ|کیا|کون|کتن|مینو/.test(text) || /^\s*(is|are|does|do|can)\b|\b(what|which|when|how|why|any|kya|kab|kaun|kaunsa|konsa|kitna|kitne)\b/i.test(text);

/** "With a dessert" adds to the order. "Dessert" alone is a new request, and shouldn't bring the old cart back up. */
export const isAddition = (text: string) => /\b(with|add|also|too|plus|along|extra|another|aur|bhi|saath)\b/i.test(text);

/** "Something milder instead" changes the order, so it stays with the same restaurant. */
export const isChange = (text: string) => /\b(swap|replace|exchange|change|instead|badal|badlo|jagah|remove|hata|hatao)\b/i.test(text);

/**
 * The words being swapped out: "swap the paneer for something milder" gives ["paneer"] when paneer is in the cart.
 * "Swap the biryani for egg biryani" gives none, because they still want biryani.
 */
export function swappedOut(text: string, cartNames: string[]): string[] {
  const [, out, wanted] = /\b(?:swap|replace|exchange)\s+(?:the |my )?(.+?)\s+(?:for|with|to)\s+(.+)/i.exec(text.toLowerCase()) ?? [];
  const inCart = cartNames.join(" ").toLowerCase().split(/[^a-z]+/);
  return (out ?? "").split(/[^a-z]+/).filter((word) => word && inCart.includes(word) && !wanted.includes(word));
}

export function replyLanguage(text: string): "English" | "Hindi" | "Hinglish" {
  if (/\p{Script=Devanagari}/u.test(text)) return "Hindi";
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const two = /\bdo plates?\b/i.test(text); // "do" alone is usually the English word
  return two || words.some((word) => HINGLISH.has(word)) ? "Hinglish" : "English";
}
