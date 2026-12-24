// Which language to answer in. Left to itself, the model drifts into Hinglish for English messages.
const HINGLISH = new Set(
  (
    "haan haa nahi nahin mat kuch koi khana khaana khane chahiye chahie mangwa mangao mangwao karo kardo kar kya hai hain " +
    "mujhe mera meri mere hum bhai yaar aur ya ke ki ka ko se wala wali teekha tikha meetha halka sasta kam zyada jyada andar " +
    "bina moongfali doodh anda jhinga theek thik accha acha jaldi abhi bhook bhookh lagi raha rahi dikhao batao batiye btao naam puri list aapke tumhare kab konsa kaunsa milega mil ruko wahi ek teen chaar paanch"
  ).split(" "),
);

export function replyLanguage(text: string): "English" | "Hindi" | "Hinglish" {
  if (/\p{Script=Devanagari}/u.test(text)) return "Hindi";
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const two = /\bdo plates?\b/i.test(text); // "do" alone is usually the English word
  return two || words.some((word) => HINGLISH.has(word)) ? "Hinglish" : "English";
}
