/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import { GoogleGenAI, Type } from "@google/genai";

// --- App State ---
let currentMode: 'single' | 'compare' = 'single';
let searchHistory: string[] = [];
let textForSharing: string = '';
let markdownForSharing:string = '';
let shareContentParts: {
    title: string;
    summary: { text: string; md: string };
    specs: { text: string; md: string };
    proscons: { text: string; md: string };
    ratings: { text: string; md: string };
    verdict: { text: string; md: string };
    hashtags: string;
} | null = null;


// --- DOM Elements ---
const reviewForm = document.getElementById('review-form') as HTMLFormElement;
const watchInput1 = document.getElementById('watch-input-1') as HTMLInputElement;
const watchInput2 = document.getElementById('watch-input-2') as HTMLInputElement;
const watchInputContainer2 = document.getElementById('watch-input-container-2') as HTMLDivElement;
const submitButton = document.getElementById('submit-button') as HTMLButtonElement;
const loader = document.getElementById('loader') as HTMLDivElement;
const skeletonLoader = document.getElementById('skeleton-loader') as HTMLDivElement;
const resultsContainer = document.getElementById('results-container') as HTMLElement;
const errorContainer = document.getElementById('error-container') as HTMLDivElement;
const modeSingleBtn = document.getElementById('mode-single') as HTMLButtonElement;
const modeCompareBtn = document.getElementById('mode-compare') as HTMLButtonElement;
const historyContainer = document.getElementById('history-container') as HTMLDivElement;
const historyList = document.getElementById('history-list') as HTMLUListElement;
const clearHistoryBtn = document.getElementById('clear-history-btn') as HTMLButtonElement;

// Share Modal Elements
const shareModalOverlay = document.getElementById('share-modal-overlay') as HTMLDivElement;
const shareModal = document.getElementById('share-modal') as HTMLDivElement;
const modalCloseBtn = document.getElementById('modal-close-btn') as HTMLButtonElement;
const shareCopyTextBtn = document.getElementById('share-copy-text') as HTMLButtonElement;
const shareCopyMarkdownBtn = document.getElementById('share-copy-markdown') as HTMLButtonElement;
const shareRedditLink = document.getElementById('share-reddit') as HTMLAnchorElement;
const shareTwitterLink = document.getElementById('share-twitter') as HTMLAnchorElement;
let shareLinkedInLink = document.getElementById('share-linkedin') as HTMLAnchorElement;
const shareEmailLink = document.getElementById('share-email') as HTMLAnchorElement;
const shareCheckboxes = document.querySelectorAll<HTMLInputElement>('input[name="share-section"]');


// --- App Initialization ---
let ai: GoogleGenAI;
try {
  ai = new GoogleGenAI({ apiKey: process.env.API_KEY! });
} catch (error) {
  console.error(error);
  showError('Failed to initialize AI. Please check your API key.');
}
loadHistory();
initializeMode();


// --- Event Listeners ---
modeSingleBtn.addEventListener('click', () => setMode('single'));
modeCompareBtn.addEventListener('click', () => setMode('compare'));

reviewForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const validationRegex = /[a-zA-Z0-9]/;

    const watchName1 = watchInput1.value.trim();
    if (!validationRegex.test(watchName1)) {
        showError("Please enter a valid watch name.");
        return;
    }
    
    if (currentMode === 'single') {
        await generateSingleReview(watchName1);
    } else {
        const watchName2 = watchInput2.value.trim();
        if (!validationRegex.test(watchName2)) {
            showError("Please enter a valid second watch name for comparison.");
            return;
        }
        if (watchName1.toLowerCase() === watchName2.toLowerCase()) {
            showError("Please enter two different watches to compare.");
            return;
        }
        await generateComparison(watchName1, watchName2);
    }
});

clearHistoryBtn.addEventListener('click', clearHistory);

historyList.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target.tagName === 'LI') {
        const query = target.dataset.query;
        if (query) {
            handleHistorySelection(query);
        }
    }
});

// Share Modal Listeners
modalCloseBtn.addEventListener('click', closeShareModal);
shareModalOverlay.addEventListener('click', closeShareModal);
shareCopyTextBtn.addEventListener('click', () => copyToClipboard(textForSharing, 'Copied Text!'));
shareCopyMarkdownBtn.addEventListener('click', () => copyToClipboard(markdownForSharing, 'Copied Markdown!'));
shareCheckboxes.forEach(checkbox => checkbox.addEventListener('change', updateGeneratedShareText));


// --- Mode Switching & Initialization ---
function initializeMode() {
    const savedMode = localStorage.getItem('watchIngishMode') as 'single' | 'compare' | null;
    if (savedMode && (savedMode === 'single' || savedMode === 'compare')) {
        setMode(savedMode);
    } else {
        setMode('single');
    }
}

function setMode(mode: 'single' | 'compare') {
    currentMode = mode;
    localStorage.setItem('watchIngishMode', mode);

    if (mode === 'single') {
        modeSingleBtn.classList.add('active');
        modeSingleBtn.ariaPressed = 'true';
        modeCompareBtn.classList.remove('active');
        modeCompareBtn.ariaPressed = 'false';
        watchInputContainer2.classList.add('hidden');
        watchInput2.required = false;
        submitButton.textContent = 'Get Review';
    } else {
        modeSingleBtn.classList.remove('active');
        modeSingleBtn.ariaPressed = 'false';
        modeCompareBtn.classList.add('active');
        modeCompareBtn.ariaPressed = 'true';
        watchInputContainer2.classList.remove('hidden');
        watchInput2.required = true;
        submitButton.textContent = 'Compare';
    }
}

// --- Core API Functions ---
async function generateSingleReview(watchName: string) {
    clearResults();
    setLoading(true);
    try {
        const prompt = `You are a world-class watch expert named "Ingish". Your task is to analyze the user input "${watchName}".

First, determine if the input refers to a specific watch model, a watch brand, or is not watch-related at all. Use real-time web search to verify this.

- **If the input IS a watch model or brand:**
  - Generate a detailed review for "${watchName}".
  - You MUST use real-time web search to gather the most up-to-date information for your review. Your analysis must be based on information from multiple diverse and reputable web sources.
  - DO NOT cite sources in your response.
  - For the 'executiveSummary', create a comprehensive overview for the 'Overview' tab by synthesizing the most important points from all other sections of your generated response (specifications, pros/cons, data insights, market position, and online consensus).
  - For the 'watchType' field, specify the category of the watch (e.g., 'Dive Watch', 'Chronograph').
  - For the 'series' field, specify the collection the watch belongs to (e.g., 'Seamaster', 'Black Bay').
  - Include the approximate market price in USD.
  - For pros and cons, provide specific, insightful points with clear elaborations.
  - For 'youtubeInsights', find the top 5 most relevant videos. Provide a brief summary for EACH individual video, then write a final 'consensus' that summarizes the key takeaways from all of them combined.
  - Create a 'websiteInsights' section. Find the top 5 most relevant web articles/reviews. For each, provide its title, URL, and a brief summary. Then, write a final 'consensus' that synthesizes the findings from all of them.
  - For the 'dataInsights', generate values and insightful explanations for each chart. For 'specificationAnalysis', compare key specs to the typical average for the watch's category (e.g., 'Dive Watch', 'Chronograph'). Your 'explanation' MUST be detailed and directly reference the specific data points from the 'gauges' you provide. For example, if the water resistance is 300m and the average is 200m, your explanation should explicitly mention this outperformance and what it means for the user. Use vivid and clear language to make the data compelling.
  - For the 'marketAndHeritage' section, provide an 'investmentPotential' rating ('Poor', 'Fair', 'Good', 'Excellent') with justification, and summarize the 'historicalSignificance'. Analyze the watch's market price history over the last 2 years. Provide 6-12 data points for the 'priceHistory.chartData' and a summary of the trend for the 'priceHistory.analysis'.
  - Your response JSON object should have 'isWatch' set to true, and the 'watch' property should contain the full review object. The 'rejectionMessage' and 'recommendations' properties should be null or omitted.

- **If the input IS NOT a watch:**
  - Your response JSON object MUST have 'isWatch' set to false.
  - Provide a polite 'rejectionMessage' explaining that the input doesn't seem to be a watch and that you specialize in watch reviews.
  - Provide a 'recommendations' array of 3-5 actual watch names that might be related to the user's query.
  - The 'watch' property in the JSON should be null or omitted.

You MUST return ONLY a single, raw JSON object. Do not add any text, explanation, or markdown formatting like \`\`\`json before or after the JSON object.
Ensure that any double quotes inside a JSON string value are properly escaped with a backslash (e.g., "key": "value with \\"quotes\\"").
The JSON object must strictly adhere to this JSON Schema:
${JSON.stringify(singleReviewResponseSchema)}
`;
        
        const [response] = await getReviewData(prompt);

        if (response.isWatch) {
            renderSingleReview(response.watch);
        } else {
            renderRejection(response);
        }
        addToHistory(watchName);

    } catch (error) {
        console.error(error);
        const message = error instanceof Error ? error.message : 'An unknown error occurred while fetching the review. Please try again.';
        showError(message);
    } finally {
        setLoading(false);
    }
}

async function generateComparison(watchName1: string, watchName2: string) {
    clearResults();
    setLoading(true);
    try {
        const prompt = `You are a world-class watch expert. Compare "${watchName1}" and "${watchName2}".
You MUST use real-time web search to gather the most up-to-date information for your comparison.
DO NOT cite sources in your response.
Provide a detailed side-by-side comparison. For each watch, include its category or type (e.g., 'Dive Watch') in the 'watchType' field and its series (e.g., 'Seamaster') in the 'series' field. Include approximate market prices in USD for both. The 'verdict' should summarize which watch is better for different users.
For the 'dataVisualization', create a 'valueComparison' by scoring each watch from 1-10 on its overall value proposition (considering features, build, brand, and price) and provide a concise explanation for the scores.
You MUST return ONLY a single, raw JSON object. Do not add any text, explanation, or markdown formatting like \`\`\`json before or after the JSON object.
Ensure that any double quotes inside a JSON string value are properly escaped with a backslash (e.g., "key": "value with \\"quotes\\"").
The JSON object must strictly adhere to this JSON Schema:
${JSON.stringify(comparisonSchema)}
`;

        const [comparisonResponse] = await getReviewData(prompt);

        renderComparison(comparisonResponse);
        addToHistory(`${watchName1} vs ${watchName2}`);

    } catch (error) {
        console.error(error);
        const message = error instanceof Error ? error.message : 'An unknown error occurred while fetching the comparison. Please try again.';
        showError(message);
    } finally {
        setLoading(false);
    }
}

async function getReviewData(prompt: string): Promise<[any]> {
    let response;
    try {
        response = await ai.models.generateContent({
            model: "gemini-2.5-flash",
            contents: prompt,
            config: {
                tools: [{ googleSearch: {} }],
            },
        });
    } catch (error) {
        console.error("Gemini API Error:", error);
        if (error instanceof Error) {
            if (error.message.includes('API key not valid')) {
                throw new Error("API key not valid. Please ensure your API key is configured correctly.");
            }
             if (error.message.includes('429')) {
                throw new Error("You have made too many requests. Please wait a moment and try again.");
            }
        }
        throw error;
    }


    const extractJson = (text: string): string | null => {
        const match = text.match(/```json\s*([\s\S]*?)\s*```|({[\s\S]*})|(\[[\s\S]*\])/);
        if (match) {
            return match[1] || match[2] || match[3];
        }
        return null;
    };

    const jsonString = extractJson(response.text);

    if (!jsonString) {
        console.error("No JSON found in response:", response.text);
        throw new Error("The model did not return a valid JSON object.");
    }

    try {
        const reviewJson = JSON.parse(jsonString);
        return [reviewJson];
    } catch (e) {
        console.error("Failed to parse JSON:", e);
        console.error("Original string that failed parsing:", jsonString);
        throw new Error("The model returned an invalid JSON object.");
    }
}

// --- Prompts and Schemas ---
const RATING_TOOLTIPS: Record<string, string> = {
    "Design": "Aesthetics, originality, and wearability.",
    "Build": "Quality of materials, finishing, and durability.",
    "Value": "Price-to-performance and feature set for the cost.",
    "Movement": "Accuracy, reliability, and technical innovation of the caliber.",
    "Heritage": "Brand history, and significance of the model in horology."
};

const detailedStringDescription = "A detailed explanation. All double quotes inside this string MUST be escaped with a backslash (e.g., 'an iconic \\\"dot over 90\\\" bezel').";

const proConSchema = {
    type: Type.OBJECT,
    properties: {
        point: { type: Type.STRING },
        elaboration: {
            type: Type.STRING,
            description: detailedStringDescription
        }
    }
};

const websiteInsightsSchema = {
    type: Type.OBJECT,
    properties: {
        consensus: {
            type: Type.STRING,
            description: "A detailed synthesis and overall summary of information from all reviewed websites. " + detailedStringDescription
        },
        websites: {
            type: Type.ARRAY,
            description: "List of top 5 most relevant web articles/reviews.",
            items: {
                type: Type.OBJECT,
                properties: {
                    title: { type: Type.STRING },
                    url: { type: Type.STRING, description: "The full URL of the website." },
                    summary: { type: Type.STRING, description: "A brief summary of this specific website/article." }
                }
            }
        }
    }
};

const youtubeInsightsSchema = {
    type: Type.OBJECT,
    properties: {
        consensus: {
            type: Type.STRING,
            description: "A detailed synthesis and overall summary of opinions from all reviewed YouTube videos. " + detailedStringDescription
        },
        videos: {
            type: Type.ARRAY,
            description: "List of top 5 most viewed/relevant YouTube videos reviewed.",
            items: {
                type: Type.OBJECT,
                properties: {
                    title: { type: Type.STRING },
                    channel: { type: Type.STRING },
                    summary: { type: Type.STRING, description: "A brief summary of this specific video." }
                }
            }
        }
    }
};

const dataInsightsSchema = {
    type: Type.OBJECT,
    properties: {
        valueProposition: {
            type: Type.OBJECT,
            properties: {
                score: { type: Type.NUMBER, description: "A score from 1-10 on overall value for money." },
                explanation: { type: Type.STRING, description: "A brief explanation of the value score." }
            }
        },
        specificationAnalysis: {
            type: Type.OBJECT,
            properties: {
                explanation: {
                    type: Type.STRING,
                    description: "A detailed, insightful summary analyzing the watch's specifications. This explanation is critical. It MUST explicitly reference the numeric values from the 'gauges' for BOTH the watch and the category average. For each gauge (e.g., 'Water Resistance'), state the watch's value (e.g., '300m') and the average (e.g., '200m'), and then explain the practical significance of this difference (e.g., 'This 100m advantage makes it suitable for professional diving, unlike the average'). Use compelling and clear language."
                },
                gauges: {
                    type: Type.ARRAY,
                    items: {
                        type: Type.OBJECT,
                        properties: {
                            label: { type: Type.STRING, description: "e.g., 'Water Resistance (m)'" },
                            value: { type: Type.NUMBER },
                            categoryAverage: { type: Type.NUMBER, description: "The typical value for this watch category." }
                        }
                    }
                }
            }
        }
    }
};

const priceHistorySchema = {
    type: Type.OBJECT,
    properties: {
        analysis: { type: Type.STRING, description: "A brief analysis of the watch's price trend over the last 1-2 years." },
        chartData: {
            type: Type.ARRAY,
            description: "An array of 6-12 data points representing price over time. Oldest date first.",
            items: {
                type: Type.OBJECT,
                properties: {
                    date: { type: Type.STRING, description: "The date for the price point, formatted as 'YYYY-MM'." },
                    price: { type: Type.NUMBER, description: "The market price in USD at that time." }
                }
            }
        }
    }
};

const marketAndHeritageSchema = {
    type: Type.OBJECT,
    properties: {
        investmentPotential: {
            type: Type.OBJECT,
            properties: {
                rating: { type: Type.STRING, description: "A rating: 'Poor', 'Fair', 'Good', or 'Excellent'." },
                explanation: { type: Type.STRING, description: "An explanation for the investment rating." }
            }
        },
        historicalSignificance: {
            type: Type.OBJECT,
            properties: {
                summary: { type: Type.STRING, description: "A summary of the watch's history and importance." }
            }
        },
        priceHistory: priceHistorySchema,
    }
};

const watchSchema = {
    type: Type.OBJECT,
    properties: {
        name: { type: Type.STRING, description: "The full, official name of the watch." },
        price: { type: Type.STRING, description: "The approximate MSRP or market price in USD, formatted like '$5,000'." },
        watchType: { type: Type.STRING, description: "The specific category or type of the watch (e.g., 'Dive Watch', 'Chronograph', 'Pilot Watch', 'Dress Watch')." },
        series: { type: Type.STRING, description: "The collection or series the watch belongs to (e.g., 'Seamaster', 'Black Bay', 'Nautilus')." },
        executiveSummary: {
            type: Type.STRING,
            description: "A comprehensive summary for the 'Overview' tab that synthesizes the most important points from all other sections, including key specifications, pros/cons, data insights, market position, and online consensus. " + detailedStringDescription
        },
        specifications: {
            type: Type.OBJECT,
            properties: {
                "Case Size": { type: Type.STRING },
                "Thickness": { type: Type.STRING },
                "Lug-to-Lug": { type: Type.STRING },
                "Lug Width": { type: Type.STRING },
                "Bezel": { type: Type.STRING },
                "Movement": { type: Type.STRING },
                "Caliber": { type: Type.STRING },
                "Power Reserve": { type: Type.STRING },
                "Water Resistance": { type: Type.STRING },
                "Material": { type: Type.STRING },
                "Crystal": { type: Type.STRING },
                "Features": { type: Type.STRING },
            }
        },
        pros: { type: Type.ARRAY, items: proConSchema },
        cons: { type: Type.ARRAY, items: proConSchema },
        ratings: {
            type: Type.OBJECT,
            properties: {
                "Design": { type: Type.NUMBER },
                "Build": { type: Type.NUMBER },
                "Value": { type: Type.NUMBER },
                "Movement": { type: Type.NUMBER },
                "Heritage": { type: Type.NUMBER },
            }
        },
        youtubeInsights: youtubeInsightsSchema,
        websiteInsights: websiteInsightsSchema,
        dataInsights: dataInsightsSchema,
        marketAndHeritage: marketAndHeritageSchema,
        relatedSearches: {
            type: Type.ARRAY,
            description: "A list of 3-5 related watch names a user might also be interested in.",
            items: { type: Type.STRING }
        }
    }
};

const singleReviewResponseSchema = {
    type: Type.OBJECT,
    properties: {
        isWatch: {
            type: Type.BOOLEAN,
            description: "Set to true if the input refers to a watch model or brand. Set to false otherwise."
        },
        watch: {
            ...watchSchema,
            description: "The full watch review object. This property should ONLY be present and populated if 'isWatch' is true."
        },
        rejectionMessage: {
            type: Type.STRING,
            description: "A polite message explaining the input is not a recognized watch. This property should ONLY be present and populated if 'isWatch' is false."
        },
        recommendations: {
            type: Type.ARRAY,
            description: "A list of 3-5 related actual watch names if the input was not a watch. This property should ONLY be present and populated if 'isWatch' is false.",
            items: { type: Type.STRING }
        }
    },
    required: ["isWatch"]
};


const comparisonDataVisualizationSchema = {
    type: Type.OBJECT,
    properties: {
        valueComparison: {
            type: Type.OBJECT,
            properties: {
                watch1Score: { type: Type.NUMBER, description: "Value score (1-10) for watch 1." },
                watch2Score: { type: Type.NUMBER, description: "Value score (1-10) for watch 2." },
                explanation: { type: Type.STRING, description: "Explanation of the value scores." }
            }
        }
    }
};

const comparisonSchema = {
    type: Type.OBJECT,
    properties: {
        watch1: watchSchema,
        watch2: watchSchema,
        verdict: {
            type: Type.STRING,
            description: "A summary of the comparison and a verdict on which watch is better for whom. " + detailedStringDescription
        },
        dataVisualization: comparisonDataVisualizationSchema
    },
    required: ["watch1", "watch2", "verdict", "dataVisualization"]
};


// --- History Management ---
function handleHistorySelection(query: string) {
    const parts = query.split(' vs ');
    if (parts.length === 2) {
        setMode('compare');
        watchInput1.value = parts[0];
        watchInput2.value = parts[1];
        reviewForm.requestSubmit();
    } else {
        setMode('single');
        watchInput1.value = query;
        watchInput2.value = '';
        reviewForm.requestSubmit();
    }
}

function loadHistory() {
    const storedHistory = localStorage.getItem('watchIngishHistory');
    if (storedHistory) {
        searchHistory = JSON.parse(storedHistory);
        renderHistory();
    }
}

function addToHistory(query: string) {
    searchHistory = searchHistory.filter(item => item.toLowerCase() !== query.toLowerCase());
    searchHistory.unshift(query);
    if (searchHistory.length > 10) {
        searchHistory.pop();
    }
    localStorage.setItem('watchIngishHistory', JSON.stringify(searchHistory));
    renderHistory();
}

function clearHistory() {
    searchHistory = [];
    localStorage.removeItem('watchIngishHistory');
    renderHistory();
}

function renderHistory() {
    historyList.innerHTML = '';
    if (searchHistory.length > 0) {
        historyContainer.classList.remove('hidden');
        searchHistory.forEach(query => {
            const li = document.createElement('li');
            li.textContent = query;
            li.dataset.query = query;
            li.setAttribute('role', 'button');
            li.setAttribute('tabindex', '0');
            historyList.appendChild(li);
        });
    } else {
        historyContainer.classList.add('hidden');
    }
}


// --- Rendering Functions ---
function renderSingleReview(review: any) {
    resultsContainer.innerHTML = ''; 

    const reviewCard = document.createElement('div');
    reviewCard.className = 'review-card';

    const header = document.createElement('header');
    header.className = 'review-header';
    header.innerHTML = `
        <h1>${review.name}</h1>
        <div class="price-display">${review.price}</div>
    `;
    reviewCard.appendChild(header);
    
    const { tabNav, tabContentContainer } = createTabs([
        { id: 'overview', label: 'Overview' },
        { id: 'specs', label: 'Specifications' },
        { id: 'procon', label: 'Pros & Cons' },
        { id: 'data', label: 'Data Insights' },
        { id: 'market', label: 'Market & Heritage' },
        { id: 'youtube', label: 'YouTube Insights' },
        { id: 'websites', label: 'Website Insights' },
    ]);
    
    tabContentContainer.appendChild(renderOverview(review));
    tabContentContainer.appendChild(renderSpecifications(review.specifications));
    tabContentContainer.appendChild(renderProsCons(review.pros, review.cons));
    tabContentContainer.appendChild(renderDataInsights(review.dataInsights));
    tabContentContainer.appendChild(renderMarketAndHeritage(review.marketAndHeritage));
    tabContentContainer.appendChild(renderYoutubeInsights(review.youtubeInsights));
    tabContentContainer.appendChild(renderWebsiteInsights(review.websiteInsights));
    
    reviewCard.appendChild(tabNav);
    reviewCard.appendChild(tabContentContainer);

    reviewCard.appendChild(renderRelatedSearches(review.relatedSearches));

    const shareSection = document.createElement('div');
    shareSection.className = 'result-section share-section';
    const shareButton = document.createElement('button');
    shareButton.textContent = 'Share This Review';
    shareButton.className = 'action-button';
    shareButton.onclick = () => {
        addToShareContent(review);
        openShareModal();
    };
    shareSection.appendChild(shareButton);
    reviewCard.appendChild(shareSection);
    
    resultsContainer.appendChild(reviewCard);

    (tabNav.querySelector('.tab-btn') as HTMLElement)?.click();
}

function renderRejection(data: { rejectionMessage: string; recommendations: string[] }) {
    resultsContainer.innerHTML = '';
    const card = document.createElement('div');
    card.className = 'review-card no-results';
    card.innerHTML = `
        <h2>Not a Watch</h2>
        <p>${data.rejectionMessage}</p>
    `;

    if (data.recommendations && data.recommendations.length > 0) {
        const recommendationsSection = renderRelatedSearches(data.recommendations);
        const heading = recommendationsSection.querySelector('h2');
        if (heading) {
            heading.textContent = 'Perhaps you were looking for one of these?';
        }
        recommendationsSection.classList.remove('result-section', 'related-searches-section');
        card.appendChild(recommendationsSection);
    }

    resultsContainer.appendChild(card);
}

function createTabs(tabsConfig: {id: string, label: string}[]) {
    const tabNav = document.createElement('nav');
    tabNav.className = 'tab-nav';
    tabNav.setAttribute('role', 'tablist');

    const tabContentContainer = document.createElement('div');
    tabContentContainer.className = 'tab-content';

    tabsConfig.forEach((tab, index) => {
        const button = document.createElement('button');
        button.className = 'tab-btn';
        button.id = `tab-btn-${tab.id}`;
        button.textContent = tab.label;
        button.setAttribute('role', 'tab');
        button.setAttribute('aria-controls', `tab-panel-${tab.id}`);
        button.setAttribute('aria-selected', index === 0 ? 'true' : 'false');
        tabNav.appendChild(button);
    });

    tabNav.addEventListener('click', (e) => {
        const target = e.target as HTMLButtonElement;
        if (!target.classList.contains('tab-btn')) return;

        tabNav.querySelectorAll('.tab-btn').forEach(btn => {
            btn.classList.remove('active');
            btn.setAttribute('aria-selected', 'false');
        });
        target.classList.add('active');
        target.setAttribute('aria-selected', 'true');

        tabContentContainer.querySelectorAll('.tab-panel').forEach(panel => {
            panel.classList.remove('active');
        });
        const panelId = target.getAttribute('aria-controls');
        const activePanel = tabContentContainer.querySelector(`#${panelId}`);
        activePanel?.classList.add('active');
    });

    return { tabNav, tabContentContainer };
}

function createTabPanel(id: string, content: HTMLElement | DocumentFragment, isActive: boolean = false): HTMLElement {
    const panel = document.createElement('div');
    panel.id = `tab-panel-${id}`;
    panel.className = `tab-panel${isActive ? ' active' : ''}`;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', `tab-btn-${id}`);
    panel.appendChild(content);
    return panel;
}

function renderOverview(review: any) {
    const fragment = document.createDocumentFragment();

    const summarySection = document.createElement('div');
    summarySection.className = 'result-section';
    summarySection.innerHTML = `
        <div class="overview-tags">
            <span class="watch-series-display">${review.series}</span>
            <span class="watch-type-display">${review.watchType}</span>
        </div>
        <h2>Executive Summary</h2>
        <p>${review.executiveSummary}</p>
    `;
    fragment.appendChild(summarySection);

    return createTabPanel('overview', fragment, true);
}

function renderSpecifications(specs: Record<string, string>) {
    const fragment = document.createDocumentFragment();
    const section = document.createElement('div');
    section.className = 'result-section';
    let listHtml = '<ul class="spec-list">';
    for (const [key, value] of Object.entries(specs)) {
        listHtml += `<li><strong>${key}</strong> <span>${value}</span></li>`;
    }
    listHtml += '</ul>';
    section.innerHTML = `<h2>Specifications</h2>${listHtml}`;
    fragment.appendChild(section);
    return createTabPanel('specs', fragment);
}

function renderProsCons(pros: any[], cons: any[]) {
    const fragment = document.createDocumentFragment();
    const section = document.createElement('div');
    section.className = 'result-section';
    section.innerHTML = `
        <h2>Pros & Cons</h2>
        <div class="pros-cons-container">
            <div class="pros-list">
                <h3>Why You'll Love It</h3>
                <ul>${(pros || []).map(p => `<li><strong>${p.point}</strong><p>${p.elaboration}</p></li>`).join('')}</ul>
            </div>
            <div class="cons-list">
                <h3>Points to Consider</h3>
                <ul>${(cons || []).map(c => `<li><strong>${c.point}</strong><p>${c.elaboration}</p></li>`).join('')}</ul>
            </div>
        </div>
    `;
    fragment.appendChild(section);
    return createTabPanel('procon', fragment);
}

function renderInsightList(items: any[], type: 'youtube' | 'website') {
    if (!items || items.length === 0) {
        return `<p>No ${type} insights available for this watch.</p>`;
    }
    let listHtml = '<ul class="insight-list">';
    items.forEach(item => {
        const title = type === 'youtube' ? `${item.title} <span>by ${item.channel}</span>` : item.title;
        const link = type === 'website' ? `<a href="${item.url}" target="_blank" rel="noopener noreferrer">${title}</a>` : `<h3>${title}</h3>`;
        listHtml += `
            <li class="insight-item">
                ${link}
                <p class="insight-summary">${item.summary}</p>
            </li>
        `;
    });
    listHtml += '</ul>';
    return listHtml;
}

function renderYoutubeInsights(data: any) {
    const fragment = document.createDocumentFragment();
    const section = document.createElement('div');
    section.className = 'result-section';
    section.innerHTML = `<h2>YouTube Insights</h2>`;
    
    section.innerHTML += renderInsightList(data.videos, 'youtube');
    
    section.innerHTML += `
        <div class="overall-summary-section">
            <h3>Overall Consensus</h3>
            <p>${data.consensus}</p>
        </div>
    `;
    
    fragment.appendChild(section);
    return createTabPanel('youtube', fragment);
}

function renderWebsiteInsights(data: any) {
    const fragment = document.createDocumentFragment();
    const section = document.createElement('div');
    section.className = 'result-section';
    section.innerHTML = `<h2>Website Insights</h2>`;

    section.innerHTML += renderInsightList(data.websites, 'website');

    section.innerHTML += `
        <div class="overall-summary-section">
            <h3>Overall Consensus</h3>
            <p>${data.consensus}</p>
        </div>
    `;

    fragment.appendChild(section);
    return createTabPanel('websites', fragment);
}

function renderDataInsights(data: any) {
    const fragment = document.createDocumentFragment();
    const specSection = document.createElement('div');
    specSection.className = 'result-section';
    specSection.innerHTML = `<h2>Specification Analysis</h2>`;

    const gaugeGrid = document.createElement('div');
    gaugeGrid.className = 'gauge-grid';
    
    if (data.specificationAnalysis?.gauges) {
        data.specificationAnalysis.gauges.forEach((gauge: any) => {
            gaugeGrid.appendChild(createGaugeChart(gauge.label, gauge.value, gauge.categoryAverage));
        });
    }
    
    const explanationDiv = document.createElement('div');
    explanationDiv.className = 'chart-explanation';
    explanationDiv.innerHTML = `
        <h4>AI Breakdown</h4>
        <p>${data.specificationAnalysis.explanation}</p>
    `;

    specSection.appendChild(gaugeGrid);
    specSection.appendChild(explanationDiv);
    
    fragment.appendChild(specSection);
    return createTabPanel('data', fragment);
}

function polarToCartesian(centerX: number, centerY: number, radius: number, angleInDegrees: number) {
    var angleInRadians = (angleInDegrees - 90) * Math.PI / 180.0;
    return {
        x: centerX + (radius * Math.cos(angleInRadians)),
        y: centerY + (radius * Math.sin(angleInRadians))
    };
}

function createGaugeChart(label: string, value: number, categoryAverage: number): HTMLElement {
    const gaugeContainer = document.createElement('div');
    gaugeContainer.className = 'gauge-container';

    const gaugeWrapper = document.createElement('div');
    gaugeWrapper.className = 'gauge-wrapper';
    
    const tooltip = document.createElement('div');
    tooltip.className = 'gauge-tooltip';
    tooltip.innerHTML = `<strong>Value:</strong> ${value.toLocaleString()}<br><strong>Average:</strong> ${categoryAverage.toLocaleString()}`;

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 120 70");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", `Gauge for ${label}: Value is ${value}, Average is ${categoryAverage}`);
    
    const higherIsBetter = !/size|thickness/i.test(label);
    const difference = value - categoryAverage;
    let colorClass = 'fair';
    const threshold = categoryAverage * 0.1;

    if (higherIsBetter) {
        if (difference > threshold) colorClass = 'good';
        else if (difference < -threshold) colorClass = 'poor';
    } else {
        if (difference < -threshold) colorClass = 'good';
        else if (difference > threshold) colorClass = 'poor';
    }

    const maxVal = Math.max(value, categoryAverage) * 1.5;
    const valueAngle = Math.min(180, (value / maxVal) * 180);
    const avgAngle = Math.min(180, (categoryAverage / maxVal) * 180);

    const valuePath = document.createElementNS("http://www.w3.org/2000/svg", "path");
    const valueCoords = polarToCartesian(60, 50, 40, -180 + valueAngle);
    valuePath.setAttribute("d", `M 20 50 A 40 40 0 ${valueAngle > 180 ? 1 : 0} 1 ${valueCoords.x} ${valueCoords.y}`);
    valuePath.setAttribute("fill", "none");
    valuePath.setAttribute("stroke-width", "10");
    valuePath.classList.add('gauge-value', colorClass);

    const trackPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
    trackPath.setAttribute("d", "M 20 50 A 40 40 0 0 1 100 50");
    trackPath.setAttribute("fill", "none");
    trackPath.setAttribute("stroke-width", "10");
    trackPath.classList.add('gauge-track');

    const avgMarker = document.createElementNS("http://www.w3.org/2000/svg", "line");
    const startCoords = polarToCartesian(60, 50, 30, -180 + avgAngle);
    const endCoords = polarToCartesian(60, 50, 50, -180 + avgAngle);
    avgMarker.setAttribute('x1', String(startCoords.x));
    avgMarker.setAttribute('y1', String(startCoords.y));
    avgMarker.setAttribute('x2', String(endCoords.x));
    avgMarker.setAttribute('y2', String(endCoords.y));
    avgMarker.classList.add('gauge-avg-marker');

    const valueText = document.createElementNS("http://www.w3.org/2000/svg", "text");
    valueText.setAttribute('x', '60');
    valueText.setAttribute('y', '45');
    valueText.textContent = value.toLocaleString();
    valueText.classList.add('gauge-text-value');
    
    svg.append(trackPath, valuePath, avgMarker, valueText);
    
    const gaugeLabelEl = document.createElement('div');
    gaugeLabelEl.className = 'gauge-label';
    gaugeLabelEl.textContent = label;

    const avgLabel = document.createElement('div');
    avgLabel.className = 'gauge-avg-label';
    avgLabel.textContent = `(Avg: ${categoryAverage.toLocaleString()})`;

    gaugeWrapper.append(svg, tooltip);
    gaugeContainer.append(gaugeWrapper, gaugeLabelEl, avgLabel);

    return gaugeContainer;
}

function renderPriceHistoryChart(data: { chartData: { date: string, price: number }[], analysis: string }): HTMLElement {
    const section = document.createElement('div');
    section.className = 'result-section price-history-section';
    section.innerHTML = '<h2>Price History (2-Year Trend)</h2>';
    
    const chartContainer = document.createElement('div');
    chartContainer.className = 'price-chart-container';

    if (!data.chartData || data.chartData.length < 2) {
        chartContainer.innerHTML = `<p>Price history data is not available.</p>`;
        section.appendChild(chartContainer);
        return section;
    }

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const width = 600;
    const height = 250;
    const margin = { top: 20, right: 20, bottom: 40, left: 60 };
    const chartWidth = width - margin.left - margin.right;
    const chartHeight = height - margin.top - margin.bottom;
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.classList.add('price-chart-svg');

    const prices = data.chartData.map(d => d.price);
    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);
    const priceRange = maxPrice - minPrice;

    const priceToY = (price: number) => margin.top + chartHeight - ((price - minPrice) / priceRange) * chartHeight;
    const indexToX = (index: number) => margin.left + (index / (data.chartData.length - 1)) * chartWidth;

    // Draw grid lines and Y-axis labels
    const gridGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
    const numGridLines = 5;
    for (let i = 0; i <= numGridLines; i++) {
        const price = minPrice + (i / numGridLines) * priceRange;
        const y = priceToY(price);
        
        const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
        line.setAttribute("x1", String(margin.left));
        line.setAttribute("y1", String(y));
        line.setAttribute("x2", String(width - margin.right));
        line.setAttribute("y2", String(y));
        line.classList.add('chart-grid');
        gridGroup.appendChild(line);

        const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
        text.setAttribute("x", String(margin.left - 10));
        text.setAttribute("y", String(y));
        text.classList.add('chart-label', 'y-label');
        text.textContent = `$${Math.round(price / 1000)}k`;
        gridGroup.appendChild(text);
    }
    svg.appendChild(gridGroup);
    
    // Draw line
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    const pathData = data.chartData.map((d, i) => `${i === 0 ? 'M' : 'L'} ${indexToX(i)} ${priceToY(d.price)}`).join(' ');
    path.setAttribute("d", pathData);
    path.classList.add('chart-line');
    svg.appendChild(path);

    // Draw X-axis labels
    const xAxisGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
    data.chartData.forEach((d, i) => {
        if (i === 0 || i === data.chartData.length - 1 || i === Math.floor(data.chartData.length / 2)) {
             const x = indexToX(i);
             const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
             text.setAttribute("x", String(x));
             text.setAttribute("y", String(height - margin.bottom + 15));
             text.classList.add('chart-label', 'x-label');
             text.textContent = d.date;
             xAxisGroup.appendChild(text);
        }
    });
    svg.appendChild(xAxisGroup);

    chartContainer.appendChild(svg);
    section.appendChild(chartContainer);

    const analysisDiv = document.createElement('div');
    analysisDiv.className = 'chart-explanation';
    analysisDiv.innerHTML = `
        <h4>AI Analysis</h4>
        <p>${data.analysis}</p>
    `;
    section.appendChild(analysisDiv);

    return section;
}


function renderMarketAndHeritage(data: any) {
    const fragment = document.createDocumentFragment();
    
    const investmentSection = document.createElement('div');
    investmentSection.className = 'result-section';
    investmentSection.innerHTML = `
        <h2>Market Position</h2>
        <div class="investment-potential">
            <span class="investment-rating ${data.investmentPotential.rating.toLowerCase()}">${data.investmentPotential.rating}</span>
            <p>${data.investmentPotential.explanation}</p>
        </div>
    `;
    fragment.appendChild(investmentSection);
    
    if (data.priceHistory) {
      fragment.appendChild(renderPriceHistoryChart(data.priceHistory));
    }

    const heritageSection = document.createElement('div');
    heritageSection.className = 'result-section';
    heritageSection.innerHTML = `
        <h2>Heritage & Significance</h2>
        <p>${data.historicalSignificance.summary}</p>
    `;
    fragment.appendChild(heritageSection);

    return createTabPanel('market', fragment);
}

function renderRelatedSearches(searches: string[]) {
    const section = document.createElement('div');
    section.className = 'result-section related-searches-section';

    if (!searches || searches.length === 0) {
        section.classList.add('hidden');
        return section;
    }

    let buttonsHtml = '';
    searches.forEach(search => {
        buttonsHtml += `<button class="related-search-btn" data-query="${search}">${search}</button>`;
    });

    section.innerHTML = `
        <h2>You Might Also Like</h2>
        <div class="related-searches-container">${buttonsHtml}</div>
    `;
    
    section.addEventListener('click', e => {
        const target = e.target as HTMLButtonElement;
        if (target.classList.contains('related-search-btn')) {
            handleHistorySelection(target.dataset.query!);
        }
    });

    return section;
}

function renderComparison(data: any) {
    resultsContainer.innerHTML = '';
    
    const container = document.createElement('div');
    container.className = 'comparison-container';

    // Verdict
    const verdictSection = document.createElement('div');
    verdictSection.className = 'result-section';
    verdictSection.innerHTML = `<h2>Verdict</h2><p>${data.verdict}</p>`;
    container.appendChild(verdictSection);
    
    // Grid
    const grid = document.createElement('div');
    grid.className = 'comparison-grid';

    [data.watch1, data.watch2].forEach((watch, index) => {
        const column = document.createElement('div');
        column.className = 'comparison-column';
        
        const header = document.createElement('header');
        header.className = 'review-header';
        header.innerHTML = `
            <h2>${watch.name}</h2>
            <div class="header-tags">
                <span class="watch-series-display">${watch.series}</span>
                <span class="watch-type-display">${watch.watchType}</span>
            </div>
            <div class="price-display">${watch.price}</div>
        `;
        column.appendChild(header);

        column.appendChild(renderSpecifications(watch.specifications).querySelector('.result-section')!);
        column.appendChild(renderProsCons(watch.pros, watch.cons).querySelector('.result-section')!);
        
        grid.appendChild(column);
    });

    container.appendChild(grid);
    resultsContainer.appendChild(container);
}


// --- UI & Utility Functions ---
function setLoading(isLoading: boolean) {
    if (isLoading) {
        submitButton.disabled = true;
        submitButton.innerHTML = `<div class="spinner small"></div> <span>Analyzing...</span>`;
        skeletonLoader.classList.remove('hidden');
        errorContainer.classList.add('hidden');
        resultsContainer.innerHTML = '';
    } else {
        submitButton.disabled = false;
        submitButton.textContent = currentMode === 'single' ? 'Get Review' : 'Compare';
        skeletonLoader.classList.add('hidden');
    }
}

function showError(message: string) {
    resultsContainer.innerHTML = '';
    errorContainer.textContent = message;
    errorContainer.classList.remove('hidden');
}

function clearResults() {
    resultsContainer.innerHTML = '';
    errorContainer.classList.add('hidden');
}

function addToShareContent(review: any) {
    const { name, executiveSummary, specifications, pros, cons, ratings, verdict } = review;
    shareContentParts = {
        title: name,
        summary: {
            text: `Executive Summary:\n${executiveSummary}`,
            md: `**Executive Summary**\n\n${executiveSummary}`
        },
        specs: {
            text: `Specifications:\n${Object.entries(specifications).map(([k, v]) => `- ${k}: ${v}`).join('\n')}`,
            md: `**Specifications**\n\n${Object.entries(specifications).map(([k, v]) => `*   **${k}:** ${v}`).join('\n')}`
        },
        proscons: {
            text: `Pros:\n${(pros || []).map((p: any) => `- ${p.point}: ${p.elaboration}`).join('\n')}\n\nCons:\n${(cons || []).map((c: any) => `- ${c.point}: ${c.elaboration}`).join('\n')}`,
            md: `**Pros & Cons**\n\n*Pros:*\n${(pros || []).map((p: any) => `*   **${p.point}:** ${p.elaboration}`).join('\n')}\n\n*Cons:*\n${(cons || []).map((c: any) => `*   **${c.point}:** ${c.elaboration}`).join('\n')}`
        },
        ratings: {
            text: `Ratings:\n${Object.entries(ratings).map(([k, v]) => `- ${k}: ${v}/10`).join('\n')}`,
            md: `**Ratings**\n\n${Object.entries(ratings).map(([k, v]) => `*   **${k}:** ${v}/10`).join('\n')}`
        },
        verdict: {
            text: verdict ? `Verdict:\n${verdict}` : '',
            md: verdict ? `**Verdict**\n\n${verdict}` : ''
        },
        hashtags: `#WatchReview #${name.replace(/\s+/g, '')}`
    };
    updateGeneratedShareText();
}

function openShareModal() {
    shareModalOverlay.classList.remove('hidden');
    shareModal.classList.remove('hidden');
}

function closeShareModal() {
    shareModalOverlay.classList.add('hidden');
    shareModal.classList.add('hidden');
}

function updateGeneratedShareText() {
    if (!shareContentParts) return;

    let selectedSectionsText: string[] = [shareContentParts.title];
    let selectedSectionsMd: string[] = [`# ${shareContentParts.title}`];
    
    shareCheckboxes.forEach(checkbox => {
        if (checkbox.checked) {
            const section = checkbox.value as keyof typeof shareContentParts;
            if (shareContentParts[section] && typeof shareContentParts[section] !== 'string') {
                const content = shareContentParts[section] as { text: string; md: string };
                selectedSectionsText.push(content.text);
                selectedSectionsMd.push(content.md);
            }
        }
    });

    textForSharing = selectedSectionsText.join('\n\n');
    markdownForSharing = selectedSectionsMd.join('\n\n');

    // Update social media links
    const shareTextEncoded = encodeURIComponent(textForSharing + '\n\n' + shareContentParts.hashtags);
    const shareTitleEncoded = encodeURIComponent(shareContentParts.title);

    shareRedditLink.href = `https://www.reddit.com/submit?title=${shareTitleEncoded}&text=${shareTextEncoded}`;
    shareTwitterLink.href = `https://twitter.com/intent/tweet?text=${shareTextEncoded}`;
    shareEmailLink.href = `mailto:?subject=${shareTitleEncoded}&body=${shareTextEncoded}`;
}


function copyToClipboard(text: string, message: string) {
    navigator.clipboard.writeText(text).then(() => {
        showToast(message, 'success');
    }).catch(err => {
        console.error('Failed to copy: ', err);
        showToast('Failed to copy text', 'error');
    });
}

function showToast(message: string, type: 'success' | 'error' | 'info' = 'info') {
    const toastContainer = document.getElementById('toast-container')!;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(() => {
        toast.classList.add('fade-out');
        toast.addEventListener('animationend', () => {
            toast.remove();
        });
    }, 3000);
}