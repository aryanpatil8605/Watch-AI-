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

// --- DOM Elements ---
const reviewForm = document.getElementById('review-form') as HTMLFormElement;
const watchInput1 = document.getElementById('watch-input-1') as HTMLInputElement;
const watchInput2 = document.getElementById('watch-input-2') as HTMLInputElement;
const watchInputContainer2 = document.getElementById('watch-input-container-2') as HTMLDivElement;
const submitButton = document.getElementById('submit-button') as HTMLButtonElement;
const loader = document.getElementById('loader') as HTMLDivElement;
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
const shareEmailLink = document.getElementById('share-email') as HTMLAnchorElement;


// --- App Initialization ---
let ai: GoogleGenAI;
try {
  ai = new GoogleGenAI({ apiKey: process.env.API_KEY! });
} catch (error) {
  console.error(error);
  showError('Failed to initialize AI. Please check your API key.');
}
loadHistory();

// --- Event Listeners ---
modeSingleBtn.addEventListener('click', () => setMode('single'));
modeCompareBtn.addEventListener('click', () => setMode('compare'));

reviewForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const watchName1 = watchInput1.value.trim();
    if (!watchName1) return;
    
    if (currentMode === 'single') {
        await generateSingleReview(watchName1);
    } else {
        const watchName2 = watchInput2.value.trim();
        if (!watchName2) {
            showError("Please enter a second watch name for comparison.");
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
            const parts = query.split(' vs ');
            if (parts.length === 2) {
                setMode('compare');
                watchInput1.value = parts[0];
                watchInput2.value = parts[1];
                reviewForm.requestSubmit();
            } else {
                setMode('single');
                watchInput1.value = parts[0];
                reviewForm.requestSubmit();
            }
        }
    }
});

// Share Modal Listeners
modalCloseBtn.addEventListener('click', closeShareModal);
shareModalOverlay.addEventListener('click', closeShareModal);
shareCopyTextBtn.addEventListener('click', () => copyToClipboard(textForSharing, 'Copied Text!'));
shareCopyMarkdownBtn.addEventListener('click', () => copyToClipboard(markdownForSharing, 'Copied Markdown!'));


// --- Mode Switching ---
function setMode(mode: 'single' | 'compare') {
    currentMode = mode;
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
    setLoading(true);
    clearResults();
    try {
        const prompt = `You are a world-class watch expert named "Ingish". Generate a detailed review for "${watchName}".
Include the approximate market price in USD.
For pros and cons, provide specific, insightful points with clear elaborations. Avoid generic statements.
You MUST return ONLY a single, raw JSON object. Do not add any text, explanation, or markdown formatting like \`\`\`json before or after the JSON object.
The JSON object must strictly adhere to this JSON Schema:
${JSON.stringify(singleReviewSchema)}
`;
        
        const [reviewResponse, groundingChunks] = await getReviewData(prompt);
        
        const imageResponse = await generateImage(reviewResponse.imagePrompt);
        const imageUrl = `data:image/jpeg;base64,${imageResponse.generatedImages[0].image.imageBytes}`;
        
        renderSingleReview(reviewResponse, imageUrl, groundingChunks);
        addToHistory(watchName);
    } catch (error) {
        console.error(error);
        showError('An error occurred while fetching the review. Please try again.');
    } finally {
        setLoading(false);
    }
}

async function generateComparison(watchName1: string, watchName2: string) {
    setLoading(true);
    clearResults();
    try {
        const prompt = `You are a world-class watch expert. Compare "${watchName1}" and "${watchName2}". Provide a detailed side-by-side comparison. Include approximate market prices in USD for both. The 'verdict' should summarize which watch is better for different users.
For pros and cons for each watch, provide specific, insightful points with clear elaborations. Avoid generic statements.
You MUST return ONLY a single, raw JSON object. Do not add any text, explanation, or markdown formatting like \`\`\`json before or after the JSON object.
The JSON object must strictly adhere to this JSON Schema:
${JSON.stringify(comparisonSchema)}
`;

        const [comparisonResponse, groundingChunks] = await getReviewData(prompt);

        const [image1Response, image2Response] = await Promise.all([
            generateImage(comparisonResponse.watch1.imagePrompt),
            generateImage(comparisonResponse.watch2.imagePrompt)
        ]);

        const imageUrl1 = `data:image/jpeg;base64,${image1Response.generatedImages[0].image.imageBytes}`;
        const imageUrl2 = `data:image/jpeg;base64,${image2Response.generatedImages[0].image.imageBytes}`;

        renderComparison(comparisonResponse, imageUrl1, imageUrl2, groundingChunks);
        addToHistory(`${watchName1} vs ${watchName2}`);

    } catch (error) {
        console.error(error);
        showError('An error occurred while fetching the comparison. Please try again.');
    } finally {
        setLoading(false);
    }
}

async function getReviewData(prompt: string): Promise<[any, any[] | undefined]> {
    const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
            tools: [{ googleSearch: {} }],
        },
    });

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
        const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
        return [reviewJson, groundingChunks];
    } catch (e) {
        console.error("Failed to parse JSON:", e);
        console.error("Original string that failed parsing:", jsonString);
        throw new Error("The model returned an invalid JSON object.");
    }
}


async function generateImage(prompt: string) {
    return ai.models.generateImages({
        model: 'imagen-4.0-generate-001',
        prompt: `Photorealistic official product shot of the ${prompt}, clean white background, studio lighting.`,
        config: {
            numberOfImages: 1,
            outputMimeType: 'image/jpeg',
            aspectRatio: '1:1',
        },
    });
}


// --- Prompts and Schemas ---
const proConSchema = {
    type: Type.OBJECT,
    properties: {
        point: { type: Type.STRING },
        elaboration: { type: Type.STRING }
    }
};

const youtubeInsightsSchema = {
    type: Type.OBJECT,
    properties: {
        consensus: { type: Type.STRING, description: "A detailed synthesis of opinions from top YouTube reviews." },
        videos: {
            type: Type.ARRAY,
            description: "List of top 5 most viewed/relevant YouTube videos reviewed.",
            items: {
                type: Type.OBJECT,
                properties: {
                    title: { type: Type.STRING },
                    channel: { type: Type.STRING },
                }
            }
        }
    }
};

const watchSchema = {
    type: Type.OBJECT,
    properties: {
        name: { type: Type.STRING, description: "The full, official name of the watch." },
        price: { type: Type.STRING, description: "The approximate MSRP or market price in USD, formatted like '$5,000'." },
        imagePrompt: { type: Type.STRING, description: "A concise prompt for generating an image of this specific watch model (e.g., 'Rolex Submariner 126610LN')." },
        executiveSummary: { type: Type.STRING, description: "A brief, engaging 1-2 sentence executive summary." },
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
        youtubeInsights: youtubeInsightsSchema
    }
};

const singleReviewSchema = watchSchema;

const comparisonSchema = {
    type: Type.OBJECT,
    properties: {
        watch1: watchSchema,
        watch2: watchSchema,
        verdict: {
            type: Type.STRING,
            description: "A summary of the comparison and a verdict on which watch is better for whom."
        }
    },
    required: ["watch1", "watch2", "verdict"]
};


// --- History Management ---
function loadHistory() {
    const storedHistory = localStorage.getItem('watchHistory');
    if (storedHistory) {
        searchHistory = JSON.parse(storedHistory);
        renderHistory();
    }
}
function saveHistory() {
    localStorage.setItem('watchHistory', JSON.stringify(searchHistory));
}
function addToHistory(query: string) {
    const existingIndex = searchHistory.indexOf(query);
    if (existingIndex > -1) {
        searchHistory.splice(existingIndex, 1);
    }
    searchHistory.unshift(query);
    if (searchHistory.length > 10) {
        searchHistory.pop();
    }
    saveHistory();
    renderHistory();
}
function clearHistory() {
    searchHistory = [];
    saveHistory();
    renderHistory();
}
function renderHistory() {
    if (searchHistory.length > 0) {
        historyContainer.classList.remove('hidden');
        historyList.innerHTML = searchHistory.map(item => `<li data-query="${item}">${item}</li>`).join('');
    } else {
        historyContainer.classList.add('hidden');
    }
}

// --- UI Rendering ---
function setLoading(isLoading: boolean) {
    if (isLoading) {
        loader.classList.remove('hidden');
        submitButton.disabled = true;
        submitButton.textContent = 'Analyzing...';
    } else {
        loader.classList.add('hidden');
        submitButton.disabled = false;
        setMode(currentMode);
    }
}
function clearResults() {
    resultsContainer.innerHTML = '';
    errorContainer.classList.add('hidden');
    errorContainer.textContent = '';
}
function showError(message: string) {
    clearResults();
    errorContainer.textContent = message;
    errorContainer.classList.remove('hidden');
}

function renderSingleReview(data: any, imageUrl: string, sources: any[] | undefined) {
    if (!data) {
        showError("Could not generate a review. The watch might be too obscure or the name misspelled.");
        return;
    }
    
    const reviewCard = document.createElement('div');
    reviewCard.className = 'review-card';

    reviewCard.innerHTML = `
        <div class="review-header">
            <h1>${data.name}</h1>
            ${renderPrice(data.price)}
        </div>
        <div class="review-main-content">
            <div class="review-visuals">
                <div class="review-image-container">
                    <img src="${imageUrl}" alt="AI generated image of ${data.name}">
                </div>
                ${renderRatings(data.ratings)}
            </div>
            <div class="review-details">
                ${renderSection('Executive Summary', data.executiveSummary)}
                ${renderSpecifications(data.specifications)}
            </div>
        </div>
        ${renderProsCons(data.pros, data.cons)}
        ${renderYoutubeInsights(data.youtubeInsights)}
        ${renderSources(sources)}
        ${renderFeedbackSection()}
        ${renderShareButton()}
    `;
    resultsContainer.appendChild(reviewCard);
    prepareShareTextSingle(data);
}

function renderComparison(data: any, imageUrl1: string, imageUrl2: string, sources: any[] | undefined) {
    const { watch1, watch2, verdict } = data;

    const comparisonContainer = document.createElement('div');
    comparisonContainer.className = 'comparison-container';

    comparisonContainer.innerHTML = `
        <div class="comparison-grid">
            ${renderComparisonColumn(watch1, imageUrl1)}
            ${renderComparisonColumn(watch2, imageUrl2)}
        </div>
        <div class="ratings-comparison">
            <h2>Ratings Comparison</h2>
            ${renderRatingsComparison(watch1.ratings, watch2.ratings, watch1.name, watch2.name)}
        </div>
        <div class="verdict-section">
            <h2>Verdict</h2>
            <p>${verdict}</p>
        </div>
        ${renderSources(sources)}
        ${renderFeedbackSection()}
        ${renderShareButton()}
    `;

    resultsContainer.appendChild(comparisonContainer);
    prepareShareTextComparison(data);
}


// --- Content Rendering Helpers ---
function renderSection(title: string, content: string): string {
    if (!content) return '';
    return `
        <div class="result-section">
            <h2>${title}</h2>
            <p>${content.replace(/\n/g, '<br>')}</p>
        </div>
    `;
}

function renderComparisonColumn(watchData: any, imageUrl: string): string {
    return `
        <div class="comparison-column">
            <div class="review-header">
                <h2>${watchData.name}</h2>
                ${renderPrice(watchData.price)}
            </div>
            <div class="review-image-container">
                <img src="${imageUrl}" alt="AI generated image of ${watchData.name}">
            </div>
            ${renderSection('Executive Summary', watchData.executiveSummary)}
            ${renderSpecifications(watchData.specifications)}
            ${renderProsCons(watchData.pros, watchData.cons)}
            ${renderYoutubeInsights(watchData.youtubeInsights)}
        </div>
    `;
}

function renderPrice(price: string | undefined): string {
    if (!price) return '';
    return `<div class="price-display">${price}</div>`;
}

function renderSpecifications(specs: Record<string, string>): string {
    if (!specs) return '';
    const specItems = Object.entries(specs)
        .filter(([, value]) => value)
        .map(([key, value]) => `<li><strong>${key}</strong> <span>${value}</span></li>`)
        .join('');

    return `
        <div class="result-section">
            <h2>Specifications</h2>
            <ul class="spec-list">${specItems}</ul>
        </div>
    `;
}

function renderProsCons(pros: any[] | undefined, cons: any[] | undefined): string {
    if ((!pros || pros.length === 0) && (!cons || cons.length === 0)) return '';
    
    const renderList = (items: any[], type: 'pros' | 'cons') => {
        if (!items || items.length === 0) return '';
        return `
            <div class="${type}-list">
                <h3>${type.charAt(0).toUpperCase() + type.slice(1)}</h3>
                <ul>
                    ${items.map(item => `
                        <li>
                            <strong>${item.point}</strong>
                            <p>${item.elaboration}</p>
                        </li>`).join('')}
                </ul>
            </div>
        `;
    };

    return `
        <div class="result-section">
            <h2>Pros & Cons</h2>
            <div class="pros-cons-container">
                ${renderList(pros || [], 'pros')}
                ${renderList(cons || [], 'cons')}
            </div>
        </div>
    `;
}

function renderRatings(ratings: Record<string, number>): string {
    if (!ratings) return '';
    const labels = Object.keys(ratings);
    const values = Object.values(ratings);
    const radarChartSvg = createRadarChart(labels, [values]);
    
    return `
        <div class="result-section">
            <h2>Ratings</h2>
            <div class="radar-chart-container">
                ${radarChartSvg}
            </div>
        </div>
    `;
}

function renderRatingsComparison(ratings1: Record<string, number>, ratings2: Record<string, number>, name1: string, name2: string): string {
    if (!ratings1 || !ratings2) return '';
    const labels = Object.keys(ratings1);
    const values1 = Object.values(ratings1);
    const values2 = Object.values(ratings2);
    const radarChartSvg = createRadarChart(labels, [values1, values2], ['#cda434', '#03a9f4']);

    return `
        <div class="radar-chart-container">
            ${radarChartSvg}
             <div class="radar-legend">
                <span class="legend-item"><span class="legend-color" style="background-color: #cda434;"></span>${name1}</span>
                <span class="legend-item"><span class="legend-color" style="background-color: #03a9f4;"></span>${name2}</span>
            </div>
        </div>
    `;
}


function renderYoutubeInsights(insights: any): string {
    if (!insights || !insights.videos || insights.videos.length === 0) return '';
    
    const videoLinks = insights.videos.map((video: any) => 
        `<li>
            <a href="https://www.youtube.com/results?search_query=${encodeURIComponent(video.title + ' ' + video.channel)}" target="_blank" rel="noopener noreferrer">
                <strong>${video.title}</strong> - <span>${video.channel}</span>
            </a>
        </li>`
    ).join('');

    return `
        <div class="result-section">
            <h2>YouTube Consensus</h2>
            <div class="youtube-videos">
                <h3>Key Video Sources</h3>
                <ul>${videoLinks}</ul>
            </div>
            <details class="youtube-deep-dive">
                <summary>YouTube Deep Dive</summary>
                <p>${insights.consensus}</p>
            </details>
        </div>
    `;
}

function renderSources(sources: any[] | undefined): string {
    if (!sources || sources.length === 0) return '';
    const sourceLinks = sources.map(source => {
        if (source.web) {
            return `<li><a href="${source.web.uri}" target="_blank" rel="noopener noreferrer">${source.web.title || source.web.uri}</a></li>`;
        }
        return '';
    }).join('');

    return `
        <div class="result-section">
            <h2>Web Sources</h2>
            <ul id="sources-list">${sourceLinks}</ul>
        </div>
    `;
}

function renderShareButton(): string {
    return `<div class="result-section share-section">
                <button id="share-btn" class="action-button">Share Review</button>
            </div>`;
}

function renderFeedbackSection(): string {
    return `
        <div class="result-section feedback-section">
            <h3>Was this result helpful?</h3>
            <div class="feedback-buttons">
                <button class="feedback-btn" data-feedback="up" aria-label="Helpful result">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z"></path></svg>
                </button>
                <button class="feedback-btn" data-feedback="down" aria-label="Not helpful result">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M15 3H6c-.83 0-1.54.5-1.84 1.22l-3.02 7.05c-.09.23-.14.47-.14.73v2c0 1.1.9 2 2 2h6.31l-.95 4.57-.03.32c0 .41.17.79.44 1.06L9.83 23l6.59-6.59c.36-.36.58-.86.58-1.41V5c0-1.1-.9-2-2-2zm4 0v12h4V3h-4z"></path></svg>
                </button>
            </div>
        </div>
    `;
}


document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    
    if (target && target.id === 'share-btn') {
        openShareModal();
    }

    const feedbackBtn = target.closest<HTMLButtonElement>('.feedback-btn');
    if (feedbackBtn) {
        const container = feedbackBtn.closest<HTMLDivElement>('.feedback-buttons');
        if (!container || container.dataset.answered) return;

        container.dataset.answered = 'true';
        container.querySelectorAll('.feedback-btn').forEach(btn => btn.classList.remove('selected'));
        feedbackBtn.classList.add('selected');
        showToast('Thanks for your feedback!', 'success');
    }
});

// --- Radar Chart ---
function createRadarChart(labels: string[], datasets: number[][], colors = ['#cda434']): string {
    const size = 300;
    const center = size / 2;
    const numLevels = 5;
    const radius = center * 0.8;
    const angleSlice = (Math.PI * 2) / labels.length;

    let svg = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-label="Radar chart of watch ratings">`;

    for (let i = 1; i <= numLevels; i++) {
        const levelRadius = (radius / numLevels) * i;
        svg += `<circle cx="${center}" cy="${center}" r="${levelRadius}" fill="none" stroke="#444" stroke-width="0.5"/>`;
    }

    labels.forEach((label, i) => {
        const x1 = center;
        const y1 = center;
        const x2 = center + radius * Math.cos(angleSlice * i - Math.PI / 2);
        const y2 = center + radius * Math.sin(angleSlice * i - Math.PI / 2);
        svg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#555" stroke-width="0.5"/>`;
        const labelX = center + (radius + 20) * Math.cos(angleSlice * i - Math.PI / 2);
        const labelY = center + (radius + 20) * Math.sin(angleSlice * i - Math.PI / 2);
        svg += `<text x="${labelX}" y="${labelY}" font-size="11" fill="#a0a0a0" text-anchor="middle" dominant-baseline="middle">${label}</text>`;
    });

    datasets.forEach((data, dIndex) => {
        const color = colors[dIndex % colors.length];
        const points = data.map((value, i) => {
            const r = (value / 10) * radius;
            const x = center + r * Math.cos(angleSlice * i - Math.PI / 2);
            const y = center + r * Math.sin(angleSlice * i - Math.PI / 2);
            return { x, y };
        });

        const pointsString = points.map(p => `${p.x},${p.y}`).join(' ');
        svg += `<polygon points="${pointsString}" fill="${color}33" stroke="${color}" stroke-width="2"/>`;

        points.forEach(p => {
            svg += `<circle cx="${p.x}" cy="${p.y}" r="3" fill="${color}" />`;
        });
    });

    svg += '</svg>';
    return svg;
}

// --- Sharing & Utility Functionality ---
function openShareModal() {
    shareModal.classList.remove('hidden');
    shareModalOverlay.classList.remove('hidden');
}

function closeShareModal() {
    shareModal.classList.add('hidden');
    shareModalOverlay.classList.add('hidden');
}

function showToast(message: string, type: 'success' | 'error' | 'info' = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    toast.setAttribute('role', 'alert');

    container.appendChild(toast);

    setTimeout(() => {
        toast.classList.add('fade-out');
        toast.addEventListener('animationend', () => {
            toast.remove();
        });
    }, 2500);
}

async function copyToClipboard(text: string, successMessage: string) {
    try {
        await navigator.clipboard.writeText(text);
        showToast(successMessage, 'success');
    } catch (err) {
        showToast('Failed to Copy', 'error');
    }
}

function formatProsConsForShare(items: any[], type: string): string {
    if (!items || items.length === 0) return '';
    return `\n**${type}**\n${items.map(p => `- ${p.point}: ${p.elaboration}`).join('\n')}`;
}

function formatSpecsForShare(specs: Record<string, string>): string {
    return Object.entries(specs)
        .filter(([, val]) => val)
        .map(([key, val]) => `- ${key}: ${val}`)
        .join('\n');
}

function prepareShareTextSingle(data: any) {
    const title = `Watch Review: ${data.name}`;
    const price = data.price ? `Price: ${data.price}\n` : '';
    textForSharing = `
${title}
--------------------
${price}EXECUTIVE SUMMARY
${data.executiveSummary}
--------------------
SPECIFICATIONS
${formatSpecsForShare(data.specifications)}
--------------------
PROS
${data.pros.map((p: any) => `- ${p.point}: ${p.elaboration}`).join('\n')}
--------------------
CONS
${data.cons.map((c: any) => `- ${c.point}: ${c.elaboration}`).join('\n')}
--------------------
RATINGS
${Object.entries(data.ratings).map(([key, val]) => `- ${key}: ${val}/10`).join('\n')}
    `.trim();

    markdownForSharing = `
# ${title}
### ${price ? `**Price:** ${data.price}` : ''}
### **Executive Summary**
${data.executiveSummary}
### **Specifications**
${formatSpecsForShare(data.specifications)}
${formatProsConsForShare(data.pros, 'Pros')}
${formatProsConsForShare(data.cons, 'Cons')}
### **Ratings**
${Object.entries(data.ratings).map(([key, val]) => `- ${key}: ${val}/10`).join('\n')}
    `.trim();

    updateShareLinks(title, textForSharing, markdownForSharing);
}

function prepareShareTextComparison(data: any) {
    const title = `Watch Comparison: ${data.watch1.name} vs ${data.watch2.name}`;

    const createColumn = (watch: any) => `
## ${watch.name}
**Price:** ${watch.price || 'N/A'}
**Summary:** ${watch.executiveSummary}
**Specifications:**\n${formatSpecsForShare(watch.specifications)}
${formatProsConsForShare(watch.pros, 'Pros')}
${formatProsConsForShare(watch.cons, 'Cons')}
    `;

    textForSharing = `
${title}
====================
${createColumn(data.watch1)}
====================
${createColumn(data.watch2)}
====================
**VERDICT**
${data.verdict}
    `.trim();

    markdownForSharing = `# ${title}\n${createColumn(data.watch1)}\n---\n${createColumn(data.watch2)}\n---\n### Verdict\n${data.verdict}`;

    updateShareLinks(title, textForSharing, markdownForSharing);
}

function updateShareLinks(title: string, text: string, markdown: string) {
    const tweetText = encodeURIComponent(`${title}\n\n${text.substring(0, 250)}...`);
    shareTwitterLink.href = `https://twitter.com/intent/tweet?text=${tweetText}`;

    const emailBody = encodeURIComponent(text);
    shareEmailLink.href = `mailto:?subject=${encodeURIComponent(title)}&body=${emailBody}`;
    
    const redditTitle = encodeURIComponent(title);
    const redditBody = encodeURIComponent(markdown);
    shareRedditLink.href = `https://www.reddit.com/submit?title=${redditTitle}&selftext=${redditBody}`;
}