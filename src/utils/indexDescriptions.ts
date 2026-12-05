export interface IndexDescription {
  symbol: string;
  name: string;
  region: "Polska (GPW)" | "Niemcy (Xetra)" | "Wielka Brytania (LSE)" | "Strefa Euro" | "Rynek Krypto";
  exchange: string;
  currency: "PLN" | "EUR" | "GBP" | "USD (pkt)";
  constituentsCount: string;
  indexType: "Dochodowy (Total Return)" | "Cenowy (Price Return)";
  summary: string;
  methodology: string;
  keySectors: string;
  investorNote: string;
}

export const INDEX_DESCRIPTIONS: Record<string, IndexDescription> = {
  WIG: {
    symbol: "WIG",
    name: "Warszawski Indeks Giełdowy (WIG)",
    region: "Polska (GPW)",
    exchange: "GPW Warszawa",
    currency: "PLN",
    constituentsCount: "Wszystkie spółki Głównego Rynku GPW spełniające kryteria płynności",
    indexType: "Dochodowy (Total Return)",
    summary:
      "Najstarszy i najszerszy indeks Giełdy Papierów Wartościowych w Warszawie (notowany od 1991 r.). Obejmuje zarówno spółki krajowe, jak i zagraniczne notowane na Głównym Rynku GPW.",
    methodology:
      "Ważony kapitalizacją w wolnym obrocie (free-float) z limitem udziału pojedynczej spółki (maks. 10%) oraz pojedynczego sektora. Jako indeks dochodowy uwzględnia wypłacane dywidendy oraz prawa poboru.",
    keySectors: "Banki i finanse, energetyka, paliwa, handel detaliczny, surowce, gry wideo",
    investorNote:
      "Dobry punkt odniesienia dla całego polskiego rynku akcji w długim terminie — dzięki uwzględnianiu dywidend lepiej oddaje całkowitą stopę zwrotu niż indeks cenowy WIG20.",
  },
  WIG20: {
    symbol: "WIG20",
    name: "Indeks WIG20",
    region: "Polska (GPW)",
    exchange: "GPW Warszawa",
    currency: "PLN",
    constituentsCount: "20 największych i najbardziej płynnych spółek GPW",
    indexType: "Cenowy (Price Return)",
    summary:
      "Główny indeks polskich „blue chipów”, obliczany od 1994 r. Stanowi podstawę dla kontraktów terminowych, opcji oraz najpopularniejszych funduszy ETF na polski rynek.",
    methodology:
      "Dobór oparty na wartości obrotów i kapitalizacji w wolnym obrocie (free-float). Udział jednej spółki ograniczony do 15%, a w indeksie może znajdować się maksymalnie 5 spółek z jednego sektora.",
    keySectors: "Sektor bankowy (PKO BP, Pekao, Santander), paliwa (Orlen), surowce (KGHM), handel (Dino, Allegro, LPP)",
    investorNote:
      "Ze względu na duży udział banków i spółek z udziałem Skarbu Państwa WIG20 jest silnie wrażliwy na decyzje RPP, politykę dywidendową oraz globalny sentyment do rynków wschodzących. Nie uwzględnia dywidend (do tego służy WIG20TR).",
  },
  MWIG40: {
    symbol: "mWIG40",
    name: "Indeks mWIG40",
    region: "Polska (GPW)",
    exchange: "GPW Warszawa",
    currency: "PLN",
    constituentsCount: "40 średnich spółek GPW (kolejne po WIG20)",
    indexType: "Cenowy (Price Return)",
    summary:
      "Indeks grupujący 40 średnich przedsiębiorstw notowanych na Głównym Rynku GPW, które pod względem wielkości i płynności znajdują się bezpośrednio za uczestnikami WIG20.",
    methodology:
      "Skład aktualizowany kwartalnie w oparciu o ranking płynności i kapitalizacji free-float. Udział pojedynczej spółki nie może przekroczyć 10%.",
    keySectors: "Przemysł, IT i oprogramowanie, deweloperzy, finanse, ochrona zdrowia i biotechnologia, e-commerce",
    investorNote:
      "Często postrzegany jako lepszy barometr kondycji polskiej gospodarki realnej niż WIG20, ponieważ zawiera mniej spółek surowcowych i państwowych, a więcej firm prywatnych o profilu wzrostowym.",
  },
  SWIG80: {
    symbol: "sWIG80",
    name: "Indeks sWIG80",
    region: "Polska (GPW)",
    exchange: "GPW Warszawa",
    currency: "PLN",
    constituentsCount: "80 małych spółek GPW (kolejne po mWIG40)",
    indexType: "Cenowy (Price Return)",
    summary:
      "Indeks małych spółek z Głównego Rynku GPW, obejmujący 80 podmiotów plasujących się w rankingu za indeksami WIG20 i mWIG40.",
    methodology:
      "Ważony kapitalizacją w wolnym obrocie z limitem 10% na pojedynczą spółkę. Charakteryzuje się niższą płynnością niż WIG20 i mWIG40.",
    keySectors: "Produkcja przemysłowa, IT, budownictwo, handel specjalistyczny, gamedev",
    investorNote:
      "Segment małych spółek potrafi oferować wyższy potencjał wzrostu w fazie ożywienia gospodarczego, ale wiąże się z większą zmiennością i szerszym spreadem przy niższych obrotach.",
  },
  NCINDEX: {
    symbol: "NCIndex",
    name: "Indeks NCIndex (NewConnect)",
    region: "Polska (GPW)",
    exchange: "NewConnect (GPW)",
    currency: "PLN",
    constituentsCount: "Wszystkie spółki notowane na rynku NewConnect",
    indexType: "Dochodowy (Total Return)",
    summary:
      "Główny indeks alternatywnego systemu obrotu NewConnect prowadzonego przez GPW, przeznaczonego dla młodych, dynamicznych i mniejszych spółek poszukujących kapitału na rozwój.",
    methodology:
      "Indeks dochodowy ważony kapitalizacją w wolnym obrocie. Maksymalny udział jednej spółki wynosi 10%.",
    keySectors: "Gry komputerowe, biotechnologia, OZE, nowe technologie, e-commerce",
    investorNote:
      "Rynek o podwyższonym ryzyku inwestycyjnym i często ograniczonej płynności — wymaga dokładnej selekcji fundamentalnej poszczególnych emitentów.",
  },
  DAX: {
    symbol: "DAX",
    name: "Indeks DAX 40 (Deutscher Aktienindex)",
    region: "Niemcy (Xetra)",
    exchange: "Deutsche Börse Xetra (Frankfurt)",
    currency: "EUR",
    constituentsCount: "40 największych i najbardziej płynnych spółek w Niemczech",
    indexType: "Dochodowy (Total Return)",
    summary:
      "Najważniejszy indeks giełdy niemieckiej i jeden z kluczowych benchmarków Europy. W 2021 r. został rozszerzony z 30 do 40 spółek oraz zaostrzono kryteria rentowności kandydatów.",
    methodology:
      "Ważony kapitalizacją w wolnym obrocie (limit 15% na spółkę). Standardowo prezentowany jako indeks dochodowy (DAX Performance), czyli reinwestujący dywidendy brutto.",
    keySectors: "Oprogramowanie (SAP), przemysł i automatyka (Siemens), ubezpieczenia (Allianz, Munich Re), motoryzacja (Mercedes, BMW, VW), obronność (Rheinmetall), chemia",
    investorNote:
      "Spółki z DAX generują większość przychodów poza Niemcami (eksport globalny), dlatego indeks reaguje zarówno na dane z Chin i USA, jak i na kurs EUR/USD oraz decyzje EBC.",
  },
  MDAX: {
    symbol: "MDAX",
    name: "Indeks MDAX (Mid-Cap DAX)",
    region: "Niemcy (Xetra)",
    exchange: "Deutsche Börse Xetra (Frankfurt)",
    currency: "EUR",
    constituentsCount: "50 średnich spółek niemieckich (kolejne po DAX 40)",
    indexType: "Dochodowy (Total Return)",
    summary:
      "Indeks niemieckich spółek średniej wielkości z sektorów tradycyjnych (z wyłączeniem czysto technologicznych lub uzupełniający DAX), notowanych w segmencie Prime Standard.",
    methodology:
      "Ważony kapitalizacją free-float, z kwartalną rewizją składu i kryteriami płynności obrotu na Xetra.",
    keySectors: "Lotnictwo (Lufthansa), przemysł ciężki, nieruchomości (LEG Immobilien), obronność, dobra konsumpcyjne",
    investorNote:
      "MDAX jest silniej powiązany z koniunkturą wewnętrzną Niemiec i Europy oraz kosztami finansowania (stopy procentowe EBC) niż globalny DAX 40.",
  },
  TECDAX: {
    symbol: "TECDAX",
    name: "Indeks TecDAX",
    region: "Niemcy (Xetra)",
    exchange: "Deutsche Börse Xetra (Frankfurt)",
    currency: "EUR",
    constituentsCount: "30 największych niemieckich spółek technologicznych",
    indexType: "Dochodowy (Total Return)",
    summary:
      "Indeks skupiający 30 największych niemieckich przedsiębiorstw z branży technologicznej, półprzewodników, telekomunikacji i technologii medycznych.",
    methodology:
      "Ważony kapitalizacją free-float; spółki mogą należeć jednocześnie do DAX/MDAX oraz TecDAX (od reformy z 2018 r.).",
    keySectors: "Oprogramowanie (SAP, Nemetschek), półprzewodniki (Infineon), telekomunikacja (Deutsche Telekom), medtech (Carl Zeiss Meditec, Siemens Healthineers)",
    investorNote:
      "Europejski odpowiednik węższego sektora technologicznego — wyższa wrażliwość na zmiany rentowności obligacji i globalny cykl popytu na półprzewodniki oraz IT.",
  },
  FTSE100: {
    symbol: "FTSE100",
    name: "Indeks FTSE 100 („Footsie”)",
    region: "Wielka Brytania (LSE)",
    exchange: "London Stock Exchange (LSE)",
    currency: "GBP",
    constituentsCount: "100 największych spółek na London Stock Exchange",
    indexType: "Cenowy (Price Return)",
    summary:
      "Flagowy indeks londyńskiej giełdy uruchomiony w 1984 r., obejmujący 100 spółek o najwyższej kapitalizacji na LSE.",
    methodology:
      "Ważony kapitalizacją w wolnym obrocie, przeliczany na bieżąco w trakcie sesji LSE (08:00–16:30 czasu londyńskiego). Wersja podstawowa jest indeksem cenowym.",
    keySectors: "Energetyka i ropa (Shell, BP), farmacja (AstraZeneca, GSK), banki (HSBC, Barclays, Lloyds), surowce (Rio Tinto, Glencore), dobra podstawowe (Unilever, Diageo)",
    investorNote:
      "Około 70–80% przychodów spółek z FTSE 100 pochodzi spoza Wielkiej Brytanii, dlatego słabszy funt (GBP) często wspiera notowania indeksu. Znany z relatywnie wysokiej stopy dywidendy.",
  },
  FTSE250: {
    symbol: "FTSE250",
    name: "Indeks FTSE 250",
    region: "Wielka Brytania (LSE)",
    exchange: "London Stock Exchange (LSE)",
    currency: "GBP",
    constituentsCount: "250 średnich spółek na LSE (miejsca 101–350)",
    indexType: "Cenowy (Price Return)",
    summary:
      "Indeks spółek średniej wielkości notowanych na London Stock Exchange, stanowiący naturalne zaplecze dla FTSE 100.",
    methodology:
      "Ważony kapitalizacją w wolnym obrocie, z kwartalną rewizją składu przeprowadzaną przez FTSE Russell.",
    keySectors: "Finanse i fundusze inwestycyjne, handel detaliczny (Marks & Spencer), lotnictwo (easyJet), budownictwo mieszkaniowe (Taylor Wimpey), usługi krajowe",
    investorNote:
      "W przeciwieństwie do globalnego FTSE 100, indeks FTSE 250 jest znacznie mocniej skorelowany z kondycją brytyjskiej gospodarki, rynkiem nieruchomości i decyzjami Bank of England (BoE).",
  },
  EUROSTOXX50: {
    symbol: "EUROSTOXX50",
    name: "Indeks EURO STOXX 50",
    region: "Strefa Euro",
    exchange: "Rynki strefy euro (Xetra, Euronext)",
    currency: "EUR",
    constituentsCount: "50 największych „blue chipów” ze strefy euro",
    indexType: "Cenowy (Price Return)",
    summary:
      "Główny benchmark dużych spółek dla całej strefy euro, obejmujący liderów sektorowych m.in. z Niemiec, Francji, Holandii, Włoch i Hiszpanii.",
    methodology:
      "Ważony kapitalizacją free-float z limitem udziału jednej spółki na poziomie 10%. Najpopularniejszy indeks bazowy dla europejskich instrumentów pochodnych i ETF-ów.",
    keySectors: "Technologia (ASML, SAP), dobra luksusowe (LVMH), przemysł (Siemens, Airbus), finanse (Allianz, BNP Paribas), energetyka (TotalEnergies)",
    investorNote:
      "Daje zdywersyfikowaną ekspozycję na największe koncerny strefy euro w jednej walucie (EUR), ograniczając ryzyko pojedynczego kraju.",
  },
  "CRYPTO-INDEX": {
    symbol: "CRYPTO-INDEX",
    name: "Indeks Rynku Krypto (Top 10)",
    region: "Rynek Krypto",
    exchange: "Koszyk Binance Spot",
    currency: "USD (pkt)",
    constituentsCount: "10 płynnych kryptowalut z limitem wag (BTC 25%, ETH 15%, altcoiny 60%)",
    indexType: "Cenowy (Price Return)",
    summary:
      "Wspólny benchmark szerokiego rynku kryptowalut, zaprojektowany na wzór indeksów giełdowych (jak WIG20 czy DAX). Pozwala ocenić ogólną kondycję rynku krypto niezależnie od dominacji samego Bitcoina.",
    methodology:
      "Koszyk 10 reprezentatywnych aktywów ważony z limitem wag: BTC (25%), ETH (15%), SOL (12%), ADA (8%), DOT (8%), UNI (8%), AAVE (8%), MKR (6%), LDO (5%), DOGE (5%). Wartość bazowa wynosi 1 000 pkt.",
    keySectors: "Layer 1 (BTC, ETH, SOL, ADA, DOT), DeFi (UNI, AAVE, MKR, LDO), segment detaliczny/meme (DOGE)",
    investorNote:
      "Służy jako punkt odniesienia do analizy siły relatywnej: jeśli wybrany altcoin rośnie szybciej niż CRYPTO-INDEX, generuje przewagę (alpha) względem szerokiego rynku kryptowalut.",
  },
};

export function getIndexDescription(symbol?: string): IndexDescription | null {
  if (!symbol) return null;
  const upper = symbol.toUpperCase();
  return INDEX_DESCRIPTIONS[upper] ?? null;
}

export const ALL_INDEX_DESCRIPTIONS: IndexDescription[] = Object.values(INDEX_DESCRIPTIONS);
