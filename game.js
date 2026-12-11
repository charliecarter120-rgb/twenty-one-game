const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const readStored = (key, fallback) => {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch (error) {
    console.error(`Could not read saved game data (${key}).`, error);
    return fallback;
  }
};

const screens = $$(".screen");
const playerCardsEl = $("#playerCards");
const dealerCardsEl = $("#dealerCards");
const playerStatus = $("#playerStatus");
const dealerStatus = $("#dealerStatus");
const resultMessage = $("#resultMessage");
const dealButton = $("#dealButton");
const playingActions = $(".playing-actions");
const betAmountEl = $("#betAmount");
const balanceEl = $("#balance");
const roundNumber = $("#roundNumber");
const difficultyInfo = {
  easy: { name: "Easy", stand: 16 },
  normal: { name: "Normal", stand: 17 },
  hard: { name: "Hard", stand: 18 },
  nightmare: { name: "Nightmare", stand: 18 }
};
const TRUMP_TOTAL = 5;
const ADMIN_PASSWORD = "808911";

let profile = readStored("21-profile", {
  name: "Player",
  money: Number(localStorage.getItem("21-balance") ?? 2500),
  xp: 0,
  trophies: 0,
  bestBalance: Number(localStorage.getItem("21-balance") ?? 2500)
});
let stats = readStored("21-stats", { hands: 0, wins: 0, streak: 0, best: 0 });
let mentions = readStored("21-mentions", []);
let balance = Number(profile.money) || 0;
let bet = 250;
let round = Number(localStorage.getItem("21-round") ?? 0);
let selectedDifficulty = "normal";
let gameMode = "ai";
let deck = [];
let hands = [];
let dealerCards = [];
let activeHand = 0;
let phase = "betting";
let soundEnabled = true;
let audioContext;
let peeked = false;
let insured = new Set();
let trumpsUsed = 0;
let usedTrumps = new Set();
let luckyDraw = new Set();
let forcedStand = new Set();
let pendingBustHand = -1;
let playerId = readStored("21-player-id", `P-${Math.random().toString(36).slice(2, 8).toUpperCase()}`);
let storyProgress = Number(localStorage.getItem("21-story-progress") || 0);

function formatMoney(value) {
  return "$" + Math.max(0, Math.floor(value)).toLocaleString("en-US");
}

function updateHeader() {
  balanceEl.textContent = formatMoney(balance);
  betAmountEl.textContent = formatMoney(bet);
  roundNumber.textContent = "ROUND " + String(round + 1).padStart(2, "0");
  $("#handsPlayed").textContent = stats.hands;
  $("#wins").textContent = stats.wins;
  $("#bestStreak").textContent = stats.best;
  $("#winRate").textContent = stats.hands ? Math.round(stats.wins / stats.hands * 100) + "%" : "—";
}

function persist() {
  profile.money = balance;
  profile.bestBalance = Math.max(Number(profile.bestBalance) || 0, balance);
  localStorage.setItem("21-profile", JSON.stringify(profile));
  localStorage.setItem("21-balance", String(balance));
  localStorage.setItem("21-round", String(round));
  localStorage.setItem("21-stats", JSON.stringify(stats));
  localStorage.setItem("21-player-id", JSON.stringify(playerId));
  localStorage.setItem("21-story-progress", String(storyProgress));
  updateHeader();
}

function showScreen(id) {
  if (id !== "adminScreen" && !$("#controlRoom").hidden) {
    $("#controlRoom").hidden = true;
    $("#adminFeedback").textContent = "Control room locked.";
  }
  screens.forEach((screen) => screen.classList.toggle("active", screen.id === id));
  if (id === "leaderboardScreen") renderLeaderboard();
  if (id === "mentionsScreen") renderMentions();
  if (id === "cosmeticsScreen") renderCosmetics();
  if (id === "adminScreen" && !$("#controlRoom").hidden) updateAdminOverview();
}

function beep(type = "tap") {
  if (!soundEnabled) return;
  audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = type === "win" ? 620 : type === "lose" ? 110 : 260;
  gain.gain.setValueAtTime(.025, audioContext.currentTime);
  gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + .16);
  oscillator.connect(gain).connect(audioContext.destination);
  oscillator.start();
  oscillator.stop(audioContext.currentTime + .16);
}

function buildDeck() {
  const suits = ["♠", "♥", "♣", "♦"];
  const ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  deck = suits.flatMap((suit) => ranks.map((rank) => ({ rank, suit })));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
}

function cardValue(card) {
  if (card.rank === "A") return 11;
  if (["J", "Q", "K"].includes(card.rank)) return 10;
  return Number(card.rank);
}

function handValue(cards) {
  let value = cards.reduce((sum, card) => sum + cardValue(card), 0);
  let aces = cards.filter((card) => card.rank === "A").length;
  while (value > 21 && aces > 0) {
    value -= 10;
    aces--;
  }
  return value;
}

function cardMarkup(card, hidden = false) {
  if (hidden) return `<div class="card back card-back-${profile.cardSkin || "green"}"></div>`;
  const red = card.suit === "♥" || card.suit === "♦";
  const rot = ((Math.random() - .5) * 4).toFixed(1);
  return `<div class="card${red ? " red" : ""}" style="--rot:${rot}deg">
    <div class="card-corner"><b>${card.rank}</b><small>${card.suit}</small></div>
    <div class="card-suit">${card.suit}</div>
  </div>`;
}

function renderCards() {
  const revealDealer = phase === "dealer" || phase === "finished" || peeked;
  dealerCardsEl.innerHTML = dealerCards.map((card, index) =>
    cardMarkup(card, index === 0 && !revealDealer)).join("");
  dealerStatus.textContent = revealDealer && dealerCards.length ? handValue(dealerCards) :
    dealerCards.length ? "Hidden" : "0";
  playerCardsEl.innerHTML = hands.map((hand, index) => {
    const classes = ["hand-group"];
    if (gameMode === "multiplayer" && index === activeHand && phase === "player") classes.push("current-hand");
    const label = gameMode === "multiplayer" ? hand.name : gameMode === "story" ? `STORY · ${storyProgress + 1}/5` : "YOU";
    return `<div class="${classes.join(" ")}"><span class="hand-name">${label}</span><div class="cards">${hand.cards.map((card) => cardMarkup(card)).join("")}</div></div>`;
  }).join("");
  const current = hands[activeHand];
  playerStatus.textContent = current?.cards.length ? handValue(current.cards) : "0";
  updateTrumpButtons();
}

function updateTrumpButtons() {
  $("#trumpCount").textContent = `${Math.max(0, TRUMP_TOTAL - trumpsUsed)} AVAILABLE`;
  $$(".trump-card").forEach((button) => {
    const type = button.dataset.trump;
    const unavailable = trumpsUsed >= TRUMP_TOTAL || usedTrumps.has(type) ||
      phase !== "player" && !(phase === "bust" && type === "secondChance") ||
      type === "double" && (phase !== "player" || hands[activeHand]?.cards.length !== 2 || balance < (hands[activeHand]?.bet || bet));
    button.disabled = unavailable;
    button.classList.toggle("used", trumpsUsed >= TRUMP_TOTAL);
  });
}

function modeLabel() {
  if (gameMode === "story") return "STORY MODE";
  if (gameMode === "multiplayer") return "PASS & PLAY";
  return `AI MODE · ${difficultyInfo[selectedDifficulty].name.toUpperCase()}`;
}

function resetTable() {
  hands = [];
  dealerCards = [];
  activeHand = 0;
  phase = "betting";
  peeked = false;
  insured = new Set();
  trumpsUsed = 0;
  usedTrumps = new Set();
  luckyDraw = new Set();
  forcedStand = new Set();
  pendingBustHand = -1;
  playerCardsEl.innerHTML = "";
  dealerCardsEl.innerHTML = "";
  playerStatus.textContent = "0";
  dealerStatus.textContent = "0";
  resultMessage.textContent = gameMode === "story" ? `STORY · ${storyProgress + 1} OF 5` : "PLACE YOUR BET";
  dealButton.textContent = "Deal hand";
  dealButton.classList.remove("hidden");
  playingActions.classList.remove("active");
  updateTrumpButtons();
}

function beginDeal() {
  if (phase !== "betting" && phase !== "finished") return;
  if (balance < 50) {
    resultMessage.textContent = "NOT ENOUGH BALANCE";
    return;
  }
  bet = Math.min(balance, Math.max(50, bet));
  buildDeck();
  hands = gameMode === "multiplayer"
    ? [{ name: profile.name, cards: [], stood: false, bet }, { name: "Guest", cards: [], stood: false, bet }]
    : [{ name: profile.name, cards: [], stood: false, bet }];
  const totalStake = bet * hands.length;
  if (balance < totalStake) {
    resultMessage.textContent = "LOWER BET FOR TWO PLAYERS";
    return;
  }
  hands.forEach((hand) => { hand.cards.push(deck.pop(), deck.pop()); });
  dealerCards = [deck.pop(), deck.pop()];
  activeHand = 0;
  phase = "player";
  peeked = false;
  insured = new Set();
  trumpsUsed = 0;
  usedTrumps = new Set();
  luckyDraw = new Set();
  forcedStand = new Set();
  pendingBustHand = -1;
  round++;
  stats.hands++;
  balance -= totalStake;
  dealButton.classList.add("hidden");
  playingActions.classList.add("active");
  $("#difficultyName").textContent = modeLabel();
  resultMessage.textContent = hands.length > 1 ? `${hands[0].name.toUpperCase()}'S TURN` : "YOUR MOVE";
  renderCards();
  beep();
  persist();
  if (hands[0].cards.length === 2 && handValue(hands[0].cards) === 21) stand();
}

function hit() {
  if (phase !== "player") return;
  const hand = hands[activeHand];
  const drawn = deck.pop();
  hand.cards.push(drawn);
  renderCards();
  beep();
  if (handValue(hand.cards) > 21) {
    if (luckyDraw.has(activeHand)) {
      hand.cards.pop();
      luckyDraw.delete(activeHand);
      resultMessage.textContent = "LUCKY DRAW SAVED YOU";
      renderCards();
      return;
    }
    if (trumpsUsed < TRUMP_TOTAL) {
      phase = "bust";
      pendingBustHand = activeHand;
      playingActions.classList.remove("active");
      dealButton.textContent = "Keep the bust";
      dealButton.classList.remove("hidden");
      resultMessage.textContent = "BUST · USE SECOND CHANCE?";
      updateTrumpButtons();
    } else {
      hand.bust = true;
      nextPlayerOrDealer();
    }
    return;
  }
  if (handValue(hand.cards) === 21) stand();
  else if (forcedStand.has(activeHand)) {
    forcedStand.delete(activeHand);
    stand();
  }
}

function nextPlayerOrDealer() {
  const next = hands.findIndex((hand, index) => index > activeHand && !hand.stood && !hand.bust);
  if (next !== -1) {
    activeHand = next;
    phase = "player";
    resultMessage.textContent = `${hands[next].name.toUpperCase()}'S TURN`;
    playingActions.classList.add("active");
    renderCards();
    return;
  }
  phase = "dealer";
  playingActions.classList.remove("active");
  resultMessage.textContent = "DEALER'S TURN";
  renderCards();
  const dealerPlay = () => {
    if (handValue(dealerCards) < difficultyInfo[selectedDifficulty].stand) {
      dealerCards.push(deck.pop());
      renderCards();
      beep();
      setTimeout(dealerPlay, 480);
    } else {
      settle();
    }
  };
  setTimeout(dealerPlay, 450);
}

function stand() {
  if (phase !== "player") return;
  hands[activeHand].stood = true;
  nextPlayerOrDealer();
}

function settle() {
  phase = "finished";
  const dealerValue = handValue(dealerCards);
  let won = false;
  let lost = false;
  hands.forEach((hand, index) => {
    const value = handValue(hand.cards);
    let outcome = "push";
    if (hand.bust || value > 21) outcome = "lose";
    else if (dealerValue > 21 || value > dealerValue) outcome = "win";
    else if (value < dealerValue) outcome = "lose";
    if (outcome === "win") {
      const natural = hand.cards.length === 2 && value === 21;
      balance += hand.bet * (natural ? 2.5 : 2);
      if (gameMode !== "multiplayer" || index === 0) won = true;
    } else if (outcome === "push") {
      balance += hand.bet;
    } else {
      if (insured.has(index)) balance += Math.floor(hand.bet / 2);
      if (gameMode !== "multiplayer" || index === 0) lost = true;
    }
  });
  if (won) {
    stats.wins++;
    stats.streak++;
    stats.best = Math.max(stats.best, stats.streak);
    profile.xp = (Number(profile.xp) || 0) + 25;
    profile.trophies = (Number(profile.trophies) || 0) + 1;
    resultMessage.textContent = "YOU WIN · +25 XP";
    beep("win");
    if (gameMode === "story") {
      storyProgress++;
      if (storyProgress >= 5) {
        profile.xp += 100;
        profile.trophies += 3;
        storyProgress = 0;
        resultMessage.textContent = "STORY COMPLETE · BONUS +100 XP";
      }
    }
  } else if (lost) {
    stats.streak = 0;
    resultMessage.textContent = "DEALER WINS";
    beep("lose");
  } else {
    resultMessage.textContent = "PUSH";
  }
  activeHand = 0;
  renderCards();
  dealButton.textContent = "Next hand";
  dealButton.classList.remove("hidden");
  playingActions.classList.remove("active");
  persist();
}

function useTrump(type) {
  if (type === "secondChance" && phase === "bust" && pendingBustHand >= 0) {
    const hand = hands[pendingBustHand];
    hand.cards.pop();
    hand.bust = false;
    activeHand = pendingBustHand;
    phase = "player";
    pendingBustHand = -1;
    trumpsUsed++;
    usedTrumps.add(type);
    dealButton.classList.add("hidden");
    resultMessage.textContent = `${hand.name.toUpperCase()} · SECOND CHANCE`;
    playingActions.classList.add("active");
    renderCards();
    beep("win");
    return;
  }
  if (phase !== "player" || trumpsUsed >= TRUMP_TOTAL) return;
  if (usedTrumps.has(type)) return;
  trumpsUsed++;
  usedTrumps.add(type);
  if (type === "insurance") {
    insured.add(activeHand);
    resultMessage.textContent = "INSURANCE ACTIVE";
  } else if (type === "peek") {
    peeked = true;
    resultMessage.textContent = `DEALER SHOWS ${dealerCards[0].rank}${dealerCards[0].suit}`;
  } else if (type === "double") {
    const hand = hands[activeHand];
    if (hand.cards.length !== 2 || balance < hand.bet) {
      usedTrumps.delete(type);
      trumpsUsed--;
      return;
    }
    balance -= hand.bet;
    hand.bet *= 2;
    forcedStand.add(activeHand);
    persist();
    resultMessage.textContent = "DOUBLE DOWN · ONE CARD";
    hit();
  } else if (type === "lucky") {
    luckyDraw.add(activeHand);
    resultMessage.textContent = "LUCKY DRAW ACTIVE";
  }
  renderCards();
  beep();
}

function renderLeaderboard() {
  const rows = [{
    name: profile.name || "Player",
    wins: stats.wins,
    trophies: profile.trophies || 0,
    money: profile.bestBalance || balance,
    id: playerId
  }];
  rows.sort((a, b) => b.trophies - a.trophies || b.money - a.money);
  $("#leaderboardRows").replaceChildren(...rows.map((entry, index) => {
    const row = document.createElement("div");
    row.className = "leader-row";
    [String(index + 1).padStart(2, "0") + " / " + entry.name, entry.wins, entry.trophies, formatMoney(entry.money)]
      .forEach((text) => {
        const cell = document.createElement("span");
        cell.textContent = text;
        row.append(cell);
      });
    row.title = entry.id;
    return row;
  }));
}

function renderCosmetics() {
  const skin = profile.cardSkin || "green";
  $$(".cosmetic-option").forEach((button) => {
    button.classList.toggle("equipped", button.dataset.skin === skin);
  });
}

function storeMentions() {
  localStorage.setItem("21-mentions", JSON.stringify(mentions));
}

function renderMentions() {
  const host = $("#approvedMentions");
  host.replaceChildren();
  const approved = mentions.filter((mention) => mention.status === "approved");
  if (!approved.length) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "No approved moments yet. Send yours in for review.";
    host.append(empty);
    return;
  }
  approved.forEach((mention) => {
    const article = document.createElement("article");
    article.className = "mention-card";
    const image = document.createElement("img");
    image.src = mention.image;
    image.alt = mention.title;
    const title = document.createElement("h3");
    title.textContent = mention.title;
    const author = document.createElement("p");
    author.textContent = `Shared by ${mention.author}`;
    article.append(image, title, author);
    host.append(article);
  });
}

function renderPendingMentions() {
  const host = $("#pendingMentions");
  host.replaceChildren();
  const pending = mentions.filter((mention) => mention.status === "pending");
  if (!pending.length) {
    const note = document.createElement("p");
    note.className = "form-note";
    note.textContent = "No honourable mentions are waiting for approval.";
    host.append(note);
    return;
  }
  pending.forEach((mention) => {
    const row = document.createElement("div");
    row.className = "pending-mention";
    const image = document.createElement("img");
    image.src = mention.image;
    image.alt = "";
    const detail = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = mention.title;
    const author = document.createElement("small");
    author.textContent = `From ${mention.author}`;
    detail.append(title, author);
    const accept = document.createElement("button");
    accept.textContent = "Approve";
    accept.addEventListener("click", () => updateMention(mention.id, "approved"));
    const reject = document.createElement("button");
    reject.textContent = "Reject";
    reject.addEventListener("click", () => updateMention(mention.id, "rejected"));
    row.append(image, detail, accept, reject);
    host.append(row);
  });
}

function updateMention(id, status) {
  mentions = mentions.map((mention) => mention.id === id ? { ...mention, status } : mention);
  storeMentions();
  renderPendingMentions();
  renderMentions();
}

function updateAdminOverview() {
  $("#adminBalance").textContent = formatMoney(balance);
  $("#adminXp").textContent = Number(profile.xp) || 0;
  $("#adminTrophies").textContent = Number(profile.trophies) || 0;
  $("#profileName").value = profile.name || "Player";
  $("#editMoney").value = balance;
  $("#editXp").value = Number(profile.xp) || 0;
  $("#editTrophies").value = Number(profile.trophies) || 0;
  renderPendingMentions();
}

function openDrawer(open) {
  const drawer = $("#drawer");
  drawer.classList.toggle("open", open);
  drawer.setAttribute("aria-hidden", String(!open));
}

$("#playButton").addEventListener("click", () => {
  gameMode = "ai";
  $("#difficultyEyebrow").textContent = "AI MODE";
  $("#difficultyTitle").textContent = "Choose your level";
  showScreen("difficultyScreen");
});
$("#brand").addEventListener("click", () => showScreen("menuScreen"));
$$("[data-back]").forEach((button) => button.addEventListener("click", () => showScreen("menuScreen")));
$$("[data-mode]").forEach((button) => button.addEventListener("click", () => {
  gameMode = button.dataset.mode;
  $("#difficultyEyebrow").textContent = gameMode === "story" ? "STORY MODE" : gameMode === "multiplayer" ? "PASS & PLAY" : "AI MODE";
  $("#difficultyTitle").textContent = gameMode === "story" ? "Choose your chapter" : gameMode === "multiplayer" ? "Choose table level" : "Choose your level";
  showScreen("difficultyScreen");
}));
$$("[data-page]").forEach((button) => button.addEventListener("click", () => showScreen(button.dataset.page)));

$$("[data-difficulty]").forEach((button) => button.addEventListener("click", () => {
  selectedDifficulty = button.dataset.difficulty;
  $$("[data-difficulty]").forEach((item) => item.classList.toggle("selected", item === button));
  $("#difficultyName").textContent = modeLabel();
  showScreen("gameScreen");
  resetTable();
}));

dealButton.addEventListener("click", () => {
  if (phase === "bust" && pendingBustHand >= 0) {
    hands[pendingBustHand].bust = true;
    pendingBustHand = -1;
    dealButton.classList.add("hidden");
    nextPlayerOrDealer();
    return;
  }
  beginDeal();
});
$("#hitButton").addEventListener("click", hit);
$("#standButton").addEventListener("click", stand);
$$(".trump-card").forEach((button) => button.addEventListener("click", () => useTrump(button.dataset.trump)));
$$(".cosmetic-option").forEach((button) => button.addEventListener("click", () => {
  profile.cardSkin = button.dataset.skin;
  persist();
  renderCosmetics();
  beep();
}));

$("#betDown").addEventListener("click", () => {
  if (phase !== "betting" && phase !== "finished") return;
  bet = Math.max(50, bet - 50);
  betAmountEl.textContent = formatMoney(bet);
  beep();
});
$("#betUp").addEventListener("click", () => {
  if (phase !== "betting" && phase !== "finished") return;
  bet = Math.min(balance, bet + 50);
  betAmountEl.textContent = formatMoney(bet);
  beep();
});

$("#menuButton").addEventListener("click", () => openDrawer(true));
$("#closeDrawer").addEventListener("click", () => openDrawer(false));
$("#drawerBackdrop").addEventListener("click", () => openDrawer(false));
$("#drawerExit").addEventListener("click", () => { openDrawer(false); showScreen("menuScreen"); });

function toggleSound() {
  soundEnabled = !soundEnabled;
  $("#drawerSoundStatus").textContent = soundEnabled ? "On" : "Off";
  $("#soundButton").style.opacity = soundEnabled ? "1" : ".45";
}
$("#soundButton").addEventListener("click", toggleSound);
$("#drawerSound").addEventListener("click", toggleSound);

$("#rulesButton").addEventListener("click", () => { $("#rulesModal").classList.add("open"); $("#rulesModal").setAttribute("aria-hidden", "false"); });
$("#drawerRules").addEventListener("click", () => { openDrawer(false); $("#rulesModal").classList.add("open"); $("#rulesModal").setAttribute("aria-hidden", "false"); });
$("#closeRules").addEventListener("click", () => { $("#rulesModal").classList.remove("open"); $("#rulesModal").setAttribute("aria-hidden", "true"); });

$("#mentionForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const title = $("#mentionTitle").value.trim();
  const file = $("#mentionImage").files[0];
  const feedback = $("#mentionFeedback");
  if (!title || !file) return;
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    feedback.textContent = "Choose a PNG, JPG, or WebP image.";
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    feedback.textContent = "That image is too large. Maximum size is 2 MB.";
    return;
  }
  const reader = new FileReader();
  reader.addEventListener("load", () => {
    mentions.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      image: String(reader.result),
      author: profile.name || "Player",
      status: "pending"
    });
    try {
      storeMentions();
      feedback.textContent = "Submitted! Your moment is waiting for admin approval.";
      $("#mentionForm").reset();
      renderMentions();
    } catch (error) {
      mentions.pop();
      feedback.textContent = "Could not save this image. Try a smaller file.";
      console.error("Could not save honourable mention.", error);
    }
  });
  reader.addEventListener("error", () => {
    feedback.textContent = "Could not read that image. Please try another.";
  });
  reader.readAsDataURL(file);
});

$("#adminLogin").addEventListener("submit", (event) => {
  event.preventDefault();
  if ($("#adminPassword").value !== ADMIN_PASSWORD) {
    $("#adminFeedback").textContent = "That password did not match.";
    return;
  }
  $("#adminFeedback").textContent = "Control room unlocked.";
  $("#controlRoom").hidden = false;
  $("#adminPassword").value = "";
  updateAdminOverview();
});

$("#adminLogout").addEventListener("click", () => {
  $("#controlRoom").hidden = true;
  $("#adminFeedback").textContent = "Control room locked.";
});

$$("[data-admin-tab]").forEach((button) => button.addEventListener("click", () => {
  $$("[data-admin-tab]").forEach((tab) => tab.classList.toggle("active", tab === button));
  $$(".admin-pane").forEach((pane) => pane.classList.toggle("active", pane.id === `admin${button.dataset.adminTab[0].toUpperCase()}${button.dataset.adminTab.slice(1)}`));
  if (button.dataset.adminTab === "players" || button.dataset.adminTab === "overview") updateAdminOverview();
  if (button.dataset.adminTab === "reports") renderPendingMentions();
}));

$("#savePlayer").addEventListener("click", (event) => {
  event.preventDefault();
  profile.name = $("#profileName").value.trim().slice(0, 24) || "Player";
  balance = Math.max(0, Number($("#editMoney").value) || 0);
  profile.xp = Math.max(0, Number($("#editXp").value) || 0);
  profile.trophies = Math.max(0, Number($("#editTrophies").value) || 0);
  persist();
  updateAdminOverview();
  $("#adminFeedback").textContent = "Player profile saved.";
});

$("#clearLocalData").addEventListener("click", () => {
  if (!window.confirm("Reset this browser's local game data?")) return;
  ["21-profile", "21-balance", "21-round", "21-stats", "21-mentions", "21-player-id", "21-story-progress"].forEach((key) => localStorage.removeItem(key));
  window.location.reload();
});

window.addEventListener("keydown", (event) => {
  if (event.key.toLowerCase() === "h") hit();
  if (event.key.toLowerCase() === "s") stand();
  if (event.key === "Escape") {
    openDrawer(false);
    $("#rulesModal").classList.remove("open");
  }
});

updateHeader();
updateTrumpButtons();
