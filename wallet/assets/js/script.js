// ========== API CONFIG ==========
const API_BASE_URL = '/api'; // Relative path - works with same server
const USE_BACKEND = true; // Set to false to use localStorage only

// ========== USER MANAGEMENT ==========
const USER_STORAGE_KEY = 'sn_wallet_users';
const CURRENT_USER_KEY = 'sn_wallet_current_user';

let currentUser = null;
let currentUserId = null;

function getInitials(name) {
    if (!name) return 'UN';
    return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
}

function loadUsers() {
    const users = JSON.parse(localStorage.getItem(USER_STORAGE_KEY)) || {};
    return users;
}

function saveUsers(users) {
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(users));
}

function getCurrentUser() {
    return JSON.parse(localStorage.getItem(CURRENT_USER_KEY)) || null;
}

function setCurrentUser(user) {
    currentUser = user;
    localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(user));
}

function getUserDataKey(email) {
    return `sn_wallet_user_data_${email}`;
}

function initializeUserData(email, name) {
    const key = getUserDataKey(email);
    const existing = localStorage.getItem(key);
    
    if (!existing) {
        localStorage.setItem(key, JSON.stringify({
            email: email,
            name: name,
            budget: 0,
            transactions: [],
            categories: JSON.parse(JSON.stringify(defaultCategories)),
            lastUpdated: new Date().toISOString()
        }));
    }
}

function loadUserData(email) {
    const key = getUserDataKey(email);
    const data = localStorage.getItem(key);
    return data ? JSON.parse(data) : null;
}

function saveUserData(email, data) {
    const key = getUserDataKey(email);
    data.lastUpdated = new Date().toISOString();
    localStorage.setItem(key, JSON.stringify(data));
}

function login(name, email) {
    if (USE_BACKEND) {
        // Use backend API
        fetch(`${API_BASE_URL}/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, email })
        })
        .then(res => res.json())
        .then(data => {
            if (data.success && data.user) {
                // Backend might return the id as 'id' or 'userId'
                const resolvedId = data.user.id || data.user.userId;
                currentUserId = resolvedId;
                
                setCurrentUser({
                    id: resolvedId,
                    name: data.user.name,
                    email: data.user.email,
                    initials: getInitials(data.user.name)
                });
                
                // Load data from backend
                loadDataFromBackend(resolvedId);
                updateHeaderUser();
                showDashboard();
            } else {
                alert('Login failed: ' + (data.error || 'Unknown error'));
            }
        })
        .catch(err => {
            console.error('Login error:', err);
            alert('Cannot connect to server. Using local storage instead.');
            loginLocalStorage(name, email);
        });
    } else {
        loginLocalStorage(name, email);
    }
}

function loginLocalStorage(name, email) {
    const users = loadUsers();
    
    if (!users[email]) {
        users[email] = {
            name: name,
            email: email,
            createdAt: new Date().toISOString()
        };
        saveUsers(users);
    } else {
        users[email].name = name;
        saveUsers(users);
    }

    initializeUserData(email, name);
    const userData = loadUserData(email);
    
    setCurrentUser({
        id: null,
        name: userData.name,
        email: userData.email,
        initials: getInitials(userData.name)
    });

    monthlyBudget = userData.budget || 0;
    transactions = userData.transactions || [];
    categoryConfig = userData.categories || JSON.parse(JSON.stringify(defaultCategories));

    updateHeaderUser();
    showDashboard();
    updateCurrentMonth();
    updateStats();
    updateChartData();
    renderLegend();
    renderTable();
}

// ========== LOAD DATA FROM BACKEND ==========
async function loadDataFromBackend(userId) {
    if (!userId) return;
    try {
        // 1. Load BUDGET from backend
        try {
            const budgetRes = await fetch(`${API_BASE_URL}/budget/${userId}`);
            if (!budgetRes.ok) throw new Error('Budget fetch failed');
            const budgetData = await budgetRes.json();
            monthlyBudget = budgetData && budgetData.amount ? parseFloat(budgetData.amount) : 0;
            console.log('✅ Budget loaded:', monthlyBudget);
        } catch (err) {
            console.error('Error loading budget:', err);
            monthlyBudget = 0;
        }

        // 2. Load CATEGORIES from backend
        try {
            const categoriesRes = await fetch(`${API_BASE_URL}/categories/${userId}`);
            if (!categoriesRes.ok) throw new Error('Categories fetch failed');
            const categoriesData = await categoriesRes.json();
            
            // Start with default categories
            categoryConfig = JSON.parse(JSON.stringify(defaultCategories));
            
            if (Array.isArray(categoriesData) && categoriesData.length > 0) {
                categoriesData.forEach(cat => {
                    categoryConfig[cat.name] = {
                        emoji: cat.emoji || '📂',
                        color: cat.color || '#64748b',
                        amount: cat.amount || 0,
                        id: cat.id,
                        is_default: cat.is_default || false
                    };
                });
                console.log('✅ Categories loaded:', Object.keys(categoryConfig).length);
            }
            
            // Update category dropdown with all loaded categories
            const selector = document.getElementById('expCategory');
            if (selector) {
                selector.innerHTML = '';
                Object.keys(categoryConfig).forEach(catName => {
                    const opt = document.createElement('option');
                    opt.value = catName;
                    opt.innerText = `${categoryConfig[catName].emoji} ${catName}`;
                    selector.appendChild(opt);
                });
            }
        } catch (err) {
            console.error('Error loading categories:', err);
            categoryConfig = JSON.parse(JSON.stringify(defaultCategories));
        }
        
        // 3. Load TRANSACTIONS from backend
        try {
            const transactionsRes = await fetch(`${API_BASE_URL}/transactions/${userId}`);
            if (!transactionsRes.ok) throw new Error('Transactions fetch failed');
            const transactionsData = await transactionsRes.json();
            
            transactions = Array.isArray(transactionsData) ? transactionsData.map(t => ({
                desc: t.description || '',
                cat: t.category || 'Uncategorized',
                amt: parseFloat(t.amount) || 0,
                date: t.date || t.transaction_date || '',
                time: t.time || t.transaction_time || '',
                emoji: t.emoji || '📂',
                id: t.id
            })) : [];

            console.log(`✅ Transactions loaded: ${transactions.length} items`);

            // NOTE: Category amounts are already calculated by the backend
            // We do NOT re-aggregate here to avoid doubling the amounts
            // The backend's /api/categories/:userId endpoint already does this
        } catch (err) {
            console.error('Error loading transactions:', err);
            transactions = [];
        }
        
        // Sync everything to the view
        console.log('📊 Updating UI with loaded data...');
        updateCurrentMonth();
        updateStats();
        updateChartData();
        renderLegend();
        renderTable();
        console.log('✅ All data loaded and UI updated!');
    } catch (err) {
        console.error('Error loading data from backend:', err);
    }
}

function logout() {
    if (!currentUser) return;

    if (!USE_BACKEND) {
        const userData = {
            email: currentUser.email,
            name: currentUser.name,
            budget: monthlyBudget,
            transactions: transactions,
            categories: categoryConfig,
            lastUpdated: new Date().toISOString()
        };
        saveUserData(currentUser.email, userData);
    }

    currentUser = null;
    currentUserId = null;
    localStorage.removeItem(CURRENT_USER_KEY);
    
    monthlyBudget = 0;
    transactions = [];
    categoryConfig = JSON.parse(JSON.stringify(defaultCategories));

    showLoginScreen();
}

function updateHeaderUser() {
    if (currentUser) {
        const avatarEl = document.getElementById('headerAvatar');
        const nameEl = document.getElementById('headerUserName');
        if (avatarEl) avatarEl.innerText = currentUser.initials || 'UN';
        if (nameEl) nameEl.innerText = currentUser.name || '';
    }
}

function showLoginScreen() {
    document.getElementById('loginScreen').classList.remove('hidden');
    document.getElementById('dashboardScreen').classList.add('hidden');
    renderUserList();
}

function showDashboard() {
    document.getElementById('loginScreen').classList.add('hidden');
    document.getElementById('dashboardScreen').classList.remove('hidden');
}

function renderUserList() {
    const users = loadUsers();
    const userEmails = Object.keys(users);
    const container = document.getElementById('userListContainer');
    const itemsContainer = document.getElementById('userListItems');

    if (userEmails.length === 0) {
        if (container) container.style.display = 'none';
        const clearBtn = document.getElementById('clearDataBtn');
        if (clearBtn) clearBtn.style.display = 'none';
        return;
    }

    if (container) container.style.display = 'block';
    if (itemsContainer) {
        itemsContainer.innerHTML = '';

        userEmails.forEach(email => {
            const user = users[email];
            const item = document.createElement('div');
            item.className = 'user-item';
            item.innerHTML = `
                <div class="user-item-avatar">${getInitials(user.name)}</div>
                <div class="user-item-info">
                    <div class="user-item-name">${user.name}</div>
                    <div class="user-item-email">${email}</div>
                </div>
            `;
            item.onclick = () => {
                document.getElementById('loginName').value = user.name;
                document.getElementById('loginEmail').value = email;
                document.getElementById('loginForm').dispatchEvent(new Event('submit'));
            };
            itemsContainer.appendChild(item);
        });
    }

    const clearBtn = document.getElementById('clearDataBtn');
    if (clearBtn) clearBtn.style.display = userEmails.length > 0 ? 'block' : 'none';
}

function clearAllData() {
    if (confirm('⚠️ Are you sure? This will delete ALL user data and cannot be undone!')) {
        localStorage.clear();
        currentUser = null;
        currentUserId = null;
        monthlyBudget = 0;
        transactions = [];
        categoryConfig = JSON.parse(JSON.stringify(defaultCategories));
        
        document.getElementById('loginName').value = '';
        document.getElementById('loginEmail').value = '';
        showLoginScreen();
    }
}

// ========== STORAGE MANAGEMENT ==========
const STORAGE_KEYS = {
    BUDGET: 'sn_wallet_monthly_budget',
    TRANSACTIONS: 'sn_wallet_transactions',
    CATEGORIES: 'sn_wallet_categories',
    LAST_MONTH: 'sn_wallet_last_month'
};

function loadFromStorage() {
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const lastMonth = localStorage.getItem(STORAGE_KEYS.LAST_MONTH);

    if (lastMonth !== currentMonth) {
        localStorage.setItem(STORAGE_KEYS.LAST_MONTH, currentMonth);
        localStorage.removeItem(STORAGE_KEYS.TRANSACTIONS);
        localStorage.removeItem(STORAGE_KEYS.CATEGORIES);
    }

    monthlyBudget = parseFloat(localStorage.getItem(STORAGE_KEYS.BUDGET)) || 0;
    transactions = JSON.parse(localStorage.getItem(STORAGE_KEYS.TRANSACTIONS)) || [];
    
    const savedCategories = localStorage.getItem(STORAGE_KEYS.CATEGORIES);
    if (savedCategories) {
        try {
            Object.assign(categoryConfig, JSON.parse(savedCategories));
        } catch (e) {
            console.error('Error loading categories:', e);
        }
    }

    updateCurrentMonth();
}

function saveToStorage() {
    if (USE_BACKEND && currentUserId) {
        saveToBackend();
    } else {
        localStorage.setItem(STORAGE_KEYS.BUDGET, monthlyBudget);
        localStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(transactions));
        localStorage.setItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(categoryConfig));
    }
}

function saveToBackend() {
    if (!currentUserId) return;
    
    fetch(`${API_BASE_URL}/budget/${currentUserId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: monthlyBudget })
    }).catch(err => console.error('Error saving budget:', err));
}

// ========== VARIABLES ==========
let monthlyBudget = 0;
let transactions = [];
const defaultCategories = {
    Food: { emoji: '🍔', color: '#14b8a6', amount: 0 },
    Transport: { emoji: '🚗', color: '#f59e0b', amount: 0 },
    Entertainment: { emoji: '🎬', color: '#ef4444', amount: 0 },
    Shopping: { emoji: '🛍️', color: '#ec4899', amount: 0 },
    Bills: { emoji: '📦', color: '#8b5cf6', amount: 0 }
};
let categoryConfig = JSON.parse(JSON.stringify(defaultCategories));
let currentTransactionPeriod = 'all'; // Track selected filter period

// ========== UTILITY FUNCTIONS ==========
function getCurrentMonthString() {
    const now = new Date();
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
                        'July', 'August', 'September', 'October', 'November', 'December'];
    return `${monthNames[now.getMonth()]} ${now.getFullYear()}`;
}

function updateCurrentMonth() {
    const titleEl = document.getElementById('dashboardTitle');
    if (titleEl) {
        const monthString = getCurrentMonthString();
        titleEl.innerText = `DASHBOARD ${monthString}`;
    }
}

function getTotalSpent() {
    return Object.values(categoryConfig).reduce((acc, obj) => acc + (obj.amount || 0), 0);
}

function getTodaySpent() {
    const today = new Date().toISOString().split('T')[0];
    return transactions
        .filter(t => t.date === today || t.transactionDate === today)
        .reduce((sum, t) => sum + (t.amt || t.amount || 0), 0);
}

function updateBudgetWarning() {
    const warning = document.getElementById('budgetWarning');
    if (!warning) return;
    
    const total = getTotalSpent();
    
    if (monthlyBudget === 0) {
        warning.classList.remove('show');
        return;
    }

    const remaining = monthlyBudget - total;
    const percentUsed = (total / monthlyBudget) * 100;

    warning.classList.add('show');

    if (remaining < 0) {
        warning.classList.add('budget-exceeded');
        warning.innerText = `⚠️ Budget Exceeded! You've spent ₹${total.toFixed(2)} out of ₹${monthlyBudget.toFixed(2)}. Overspent by ₹${Math.abs(remaining).toFixed(2)}`;
    } else if (percentUsed > 80) {
        warning.classList.remove('budget-exceeded');
        warning.innerText = `⚠️ Warning: You've used ${Math.round(percentUsed)}% of your budget. ₹${remaining.toFixed(2)} remaining.`;
    } else {
        warning.classList.remove('show');
    }
}

function updateStats() {
    const total = getTotalSpent();
    const today = getTodaySpent();
    const remaining = monthlyBudget - total;
    const progressPercent = monthlyBudget > 0 ? Math.min((total / monthlyBudget) * 100, 100) : 0;

    const now = new Date();
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const daysRemaining = lastDay.getDate() - now.getDate() + 1; // +1 to include today

    const today_date = new Date().toISOString().split('T')[0];
    const todayItemCount = transactions.filter(t => t.date === today_date || t.transactionDate === today_date).length;

    const todayTotalText = document.getElementById('todayTotalText');
    const monthTotalText = document.getElementById('monthTotalText');
    const centerTotalText = document.getElementById('centerTotalText');
    const budgetLeftText = document.getElementById('budgetLeftText');
    const daysRemainingText = document.getElementById('daysRemainingText');
    const todayItemsText = document.getElementById('todayItemsText');

    if (todayTotalText) todayTotalText.innerText = `₹${today.toFixed(2)}`;
    if (monthTotalText) monthTotalText.innerText = `₹${total.toFixed(2)}`;
    if (centerTotalText) centerTotalText.innerText = `₹${total.toFixed(2)}`;
    if (budgetLeftText) budgetLeftText.innerText = `₹${Math.max(0, remaining).toFixed(2)}`;
    if (daysRemainingText) daysRemainingText.innerText = `${daysRemaining} days remaining`;
    if (todayItemsText) todayItemsText.innerText = `${todayItemCount} item${todayItemCount !== 1 ? 's' : ''} today`;
    
    const fillEl = document.querySelector('.progress-bar-fill');
    if (fillEl) fillEl.style.width = progressPercent + '%';
    
    updateBudgetWarning();
}

// ========== MODAL FUNCTIONS ==========
function toggleModal(show) {
    const modal = document.getElementById('categoryModal');
    if (modal) modal.style.display = show ? 'flex' : 'none';
    if (show) {
        renderCustomCategories();
    }
}

function toggleBudgetModal(show) {
    const modal = document.getElementById('budgetModal');
    if (!modal) return;
    modal.style.display = show ? 'flex' : 'none';
    
    const inputEl = document.getElementById('budgetInput');
    const displayEl = document.getElementById('currentBudgetDisplay');
    const valEl = document.getElementById('currentBudgetValue');

    if (show && monthlyBudget > 0) {
        if (inputEl) inputEl.value = monthlyBudget;
        if (displayEl) displayEl.style.display = 'flex';
        if (valEl) valEl.innerText = `₹${monthlyBudget.toFixed(2)}`;
    } else {
        if (displayEl) displayEl.style.display = 'none';
    }
}

function toggleEditCategoryModal(show, oldName = null) {
    const modal = document.getElementById('editCategoryModal');
    if (!modal) return;
    modal.style.display = show ? 'flex' : 'none';
    
    const nameInput = document.getElementById('editCatName');
    if (show && oldName && nameInput) {
        nameInput.value = oldName;
        nameInput.dataset.oldName = oldName;
    }
}

// ========== TRANSACTION FILTERING ==========
function filterTransactionsByPeriod(period) {
    // Update global state
    currentTransactionPeriod = period;
    
    // Update active button styling
    const buttons = document.querySelectorAll('.tab-btn');
    buttons.forEach(btn => btn.classList.remove('active'));
    
    const activeBtn = document.querySelector(`button[onclick="filterTransactionsByPeriod('${period}')"]`);
    if (activeBtn) activeBtn.classList.add('active');
    
    // Re-render table with selected period
    renderTable();
}

function getFilteredTransactions() {
    if (currentTransactionPeriod === 'all') {
        return transactions;
    }
    
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    // Get local date string (YYYY-MM-DD) without UTC conversion
    const todayString = today.getFullYear() + '-' + 
                        String(today.getMonth() + 1).padStart(2, '0') + '-' + 
                        String(today.getDate()).padStart(2, '0');
    
    console.log('[DEBUG] Today filter:', { todayString, transactionCount: transactions.length });
    
    return transactions.filter(t => {
        const transDate = t.date || t.transactionDate || '';
        if (!transDate) return false;
        
        const transDateObj = new Date(transDate + 'T00:00:00');
        transDateObj.setHours(0, 0, 0, 0);
        const diffDays = Math.floor((today - transDateObj) / (1000 * 60 * 60 * 24));
        
        switch(currentTransactionPeriod) {
            case 'today':
                const isToday = transDate === todayString;
                if (isToday) console.log('[DEBUG] Today match:', transDate, todayString);
                return isToday;
            case '7days':
                return diffDays >= 0 && diffDays < 7;
            case '30days':
                return diffDays >= 0 && diffDays < 30;
            default:
                return true;
        }
    });
}

// ========== RENDERING ==========
function renderTable() {
    const tableBody = document.getElementById('transactionTableBody');
    if (!tableBody) return;
    tableBody.innerHTML = '';
    
    // Get filtered transactions based on selected period
    let allTransactions = getFilteredTransactions();
    
    // Sort by date descending (newest first), then by time descending
    allTransactions.sort((a, b) => {
        const dateA = a.date || a.transactionDate || '';
        const dateB = b.date || b.transactionDate || '';
        const dateCompare = dateB.localeCompare(dateA);
        
        if (dateCompare !== 0) return dateCompare;
        
        const timeA = a.time || a.transactionTime || '';
        const timeB = b.time || b.transactionTime || '';
        return (timeB || '').localeCompare(timeA || '');
    });

    if (allTransactions.length === 0) {
        tableBody.innerHTML = '<tr><td colspan="4" style="text-align: center; color: #94a3b8; padding: 24px;">No transactions found</td></tr>';
        return;
    }

    allTransactions.forEach(t => {
        const displayDesc = t.desc || t.description || 'No Description';
        const displayCat = t.cat || t.categoryName || 'Uncategorized';
        const displayAmt = parseFloat(t.amt || t.amount || 0);
        const displayDate = t.date || t.transactionDate || '';
        const displayTime = t.time || t.transactionTime || '';
        const displayEmoji = t.emoji || categoryConfig[displayCat]?.emoji || '📂';
        
        // Format date and time together
        let displayDateTime = '';
        if (displayDate) {
            const dateObj = new Date(displayDate + 'T00:00:00');
            const monthDay = dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            displayDateTime = displayTime ? `${monthDay} ${displayTime}` : monthDay;
        }

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td style="font-size: 12px; color: #64748b; font-weight: 500; white-space: nowrap;">${displayDateTime}</td>
            <td class="td-desc"><span>${displayEmoji}</span> ${displayDesc}</td>
            <td><span class="badge-pill"><span>${categoryConfig[displayCat]?.emoji || '📂'}</span> ${displayCat}</span></td>
            <td class="td-amt" style="text-align: right;">₹${displayAmt.toFixed(2)}</td>
        `;
        tableBody.appendChild(tr);
    });
}

function renderLegend() {
    const container = document.getElementById('chartLegendGrid');
    if (!container) return;
    container.innerHTML = '';
    let grandTotal = getTotalSpent();

    Object.keys(categoryConfig).forEach(key => {
        const cat = categoryConfig[key];
        const pct = grandTotal > 0 ? Math.round(((cat.amount || 0) / grandTotal) * 100) : 0;
        
        const item = document.createElement('div');
        item.className = "legend-item";
        item.innerHTML = `
            <div class="legend-left">
                <span class="color-dot" style="background-color: ${cat.color};"></span>
                <span style="color: #334155; font-weight: 600;">${key}</span>
            </div>
            <div class="legend-right">
                <span>${pct}%</span>
                <span>${cat.emoji}</span>
            </div>
        `;
        container.appendChild(item);
    });
}

function renderCustomCategories() {
    const customCatKeys = Object.keys(categoryConfig).filter(key => !defaultCategories.hasOwnProperty(key));
    const container = document.getElementById('customCategoryList');
    const itemsContainer = document.getElementById('customCategoryItems');

    if (!container || !itemsContainer) return;

    if (customCatKeys.length === 0) {
        container.style.display = 'none';
        return;
    }

    container.style.display = 'block';
    itemsContainer.innerHTML = '';

    customCatKeys.forEach(catName => {
        const item = document.createElement('div');
        item.className = 'category-item';
        
        const nameSpan = document.createElement('span');
        nameSpan.className = 'category-item-name';
        nameSpan.innerText = `${categoryConfig[catName].emoji} ${catName}`;
        
        const actionsDiv = document.createElement('div');
        actionsDiv.className = 'category-item-actions';
        
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'edit-cat-btn';
        editBtn.innerText = 'Edit';
        editBtn.onclick = (e) => {
            e.preventDefault();
            toggleEditCategoryModal(true, catName);
        };
        
        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'delete-cat-btn';
        deleteBtn.innerText = 'Delete';
        deleteBtn.onclick = (e) => {
            e.preventDefault();
            deleteCategory(catName);
        };
        
        actionsDiv.appendChild(editBtn);
        actionsDiv.appendChild(deleteBtn);
        
        item.appendChild(nameSpan);
        item.appendChild(actionsDiv);
        itemsContainer.appendChild(item);
    });
}

function deleteCategory(catName) {
    if (confirm(`Delete category "${catName}"? This cannot be undone.`)) {
        const catId = categoryConfig[catName]?.id;
        
        if (USE_BACKEND && currentUserId && catId) {
            // Delete from backend
            fetch(`${API_BASE_URL}/categories/${currentUserId}/${catId}`, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' }
            })
            .then(res => res.json())
            .then(data => {
                delete categoryConfig[catName];
                updateChartData();
                renderLegend();
                renderCustomCategories();
                updateStats();
                alert(`✅ Category "${catName}" deleted!`);
            })
            .catch(err => {
                console.error('Error deleting category:', err);
                alert('Error deleting category');
            });
        } else {
            delete categoryConfig[catName];
            saveToStorage();
            updateChartData();
            renderLegend();
            renderCustomCategories();
            updateStats();
            alert(`✅ Category "${catName}" deleted!`);
        }
    }
}

function renameCategory(oldName, newName) {
    if (!newName || newName.trim() === '') {
        alert('Please enter a valid category name');
        return;
    }

    newName = newName.trim();

    if (newName === oldName) {
        alert('New name is same as old name');
        return;
    }

    if (categoryConfig.hasOwnProperty(newName)) {
        alert('Category with this name already exists');
        return;
    }

    const catId = categoryConfig[oldName]?.id;
    const oldCatData = categoryConfig[oldName];

    if (USE_BACKEND && currentUserId && catId) {
        // Update in backend
        fetch(`${API_BASE_URL}/categories/${currentUserId}/${catId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: newName,
                emoji: oldCatData.emoji,
                color: oldCatData.color
            })
        })
        .then(res => res.json())
        .then(data => {
            categoryConfig[newName] = oldCatData;
            delete categoryConfig[oldName];

            const selector = document.getElementById('expCategory');
            if (selector) {
                const option = Array.from(selector.options).find(opt => opt.value === oldName);
                if (option) {
                    option.value = newName;
                    option.innerText = `${oldCatData.emoji} ${newName}`;
                }
            }

            transactions.forEach(t => {
                if (t.cat === oldName) t.cat = newName;
                if (t.categoryName === oldName) t.categoryName = newName;
            });

            updateChartData();
            renderLegend();
            renderCustomCategories();
            updateStats();
            toggleEditCategoryModal(false);
            alert(`✅ Category renamed to "${newName}"!`);
        })
        .catch(err => {
            console.error('Error renaming category:', err);
            alert('Error renaming category');
        });
    } else {
        categoryConfig[newName] = oldCatData;
        delete categoryConfig[oldName];

        const selector = document.getElementById('expCategory');
        if (selector) {
            const option = Array.from(selector.options).find(opt => opt.value === oldName);
            if (option) {
                option.value = newName;
                option.innerText = `${oldCatData.emoji} ${newName}`;
            }
        }

        transactions.forEach(t => {
            if (t.cat === oldName) t.cat = newName;
            if (t.categoryName === oldName) t.categoryName = newName;
        });

        saveToStorage();
        updateChartData();
        renderLegend();
        renderCustomCategories();
        updateStats();
        toggleEditCategoryModal(false);
        alert(`✅ Category renamed to "${newName}"!`);
    }
}

// ========== CHART SETUP ==========
let spendingChart;

function initChart() {
    const canvas = document.getElementById('spendingChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    spendingChart = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: Object.keys(categoryConfig),
            datasets: [{
                data: Object.values(categoryConfig).map(c => c.amount || 0),
                backgroundColor: Object.values(categoryConfig).map(c => c.color),
                borderWidth: 3,
                borderColor: '#ffffff',
                hoverOffset: 3
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '75%',
            plugins: { legend: { display: false } }
        }
    });
}

function updateChartData() {
    if (spendingChart) {
        spendingChart.data.labels = Object.keys(categoryConfig);
        spendingChart.data.datasets[0].data = Object.values(categoryConfig).map(c => c.amount || 0);
        spendingChart.data.datasets[0].backgroundColor = Object.values(categoryConfig).map(c => c.color);
        spendingChart.update();
    }
}

// ========== EVENT LISTENERS ==========
document.addEventListener('DOMContentLoaded', function() {
    initChart();

    const loginForm = document.getElementById('loginForm');
    if (loginForm) {
        loginForm.addEventListener('submit', function(e) {
            e.preventDefault();
            const name = document.getElementById('loginName').value.trim();
            const email = document.getElementById('loginEmail').value.trim();

            if (!name || !email) {
                alert('Please enter both name and email');
                return;
            }
            login(name, email);
        });
    }

    const clearBtn = document.getElementById('clearDataBtn');
    if (clearBtn) clearBtn.addEventListener('click', clearAllData);

    const budgetForm = document.getElementById('budgetForm');
    if (budgetForm) {
        budgetForm.addEventListener('submit', function(e) {
            e.preventDefault();
            const budgetInput = document.getElementById('budgetInput');
            const value = parseFloat(budgetInput.value);

            if (isNaN(value) || value < 0) {
                alert('Please enter a valid budget amount');
                return;
            }

            monthlyBudget = value;
            
            if (USE_BACKEND && currentUserId) {
                // Save to backend
                fetch(`${API_BASE_URL}/budget/${currentUserId}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ amount: value })
                })
                .then(res => res.json())
                .then(data => {
                    updateStats();
                    updateCurrentMonth();
                    toggleBudgetModal(false);
                    alert(`✅ Monthly budget set to ₹${value.toFixed(2)}`);
                })
                .catch(err => {
                    console.error('Error saving budget:', err);
                    alert('Error saving budget');
                });
            } else {
                saveToStorage();
                updateStats();
                updateCurrentMonth();
                toggleBudgetModal(false);
                alert(`✅ Monthly budget set to ₹${value.toFixed(2)}`);
            }
        });
    }

    const categoryForm = document.getElementById('categoryForm');
    if (categoryForm) {
        categoryForm.addEventListener('submit', function(e) {
            e.preventDefault();
            const input = document.getElementById('newCatName');
            const name = input.value.trim();

            if (!name || categoryConfig.hasOwnProperty(name)) {
                alert('Category already exists or invalid name');
                return;
            }

            const randomColor = '#' + Math.floor(Math.random()*16777215).toString(16).padStart(6, '0');
            const newCategory = { amount: 0, emoji: '📂', color: randomColor };
            
            if (USE_BACKEND && currentUserId) {
                // Save to backend
                fetch(`${API_BASE_URL}/categories/${currentUserId}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        name: name,
                        emoji: '📂',
                        color: randomColor
                    })
                })
                .then(res => res.json())
                .then(data => {
                    newCategory.id = data.id;
                    categoryConfig[name] = newCategory;

                    const selector = document.getElementById('expCategory');
                    if (selector) {
                        const opt = document.createElement('option');
                        opt.value = name;
                        opt.innerText = `📂 ${name}`;
                        selector.appendChild(opt);
                        selector.value = name;
                    }

                    updateChartData();
                    renderLegend();
                    toggleModal(false);
                    input.value = '';
                    alert(`✅ Category "${name}" created!`);
                })
                .catch(err => {
                    console.error('Error creating category:', err);
                    alert('Error creating category');
                });
            } else {
                categoryConfig[name] = newCategory;
                saveToStorage();

                const selector = document.getElementById('expCategory');
                if (selector) {
                    const opt = document.createElement('option');
                    opt.value = name;
                    opt.innerText = `📂 ${name}`;
                    selector.appendChild(opt);
                    selector.value = name;
                }

                updateChartData();
                renderLegend();
                toggleModal(false);
                input.value = '';
            }
        });
    }

    const editCategoryForm = document.getElementById('editCategoryForm');
    if (editCategoryForm) {
        editCategoryForm.addEventListener('submit', function(e) {
            e.preventDefault();
            const newName = document.getElementById('editCatName').value.trim();
            const oldName = document.getElementById('editCatName').dataset.oldName;
            renameCategory(oldName, newName);
        });
    }

    const expenseForm = document.getElementById('expenseForm');
    if (expenseForm) {
        expenseForm.addEventListener('submit', function(e) {
            e.preventDefault();
            
            const amtIn = document.getElementById('expAmount');
            const catIn = document.getElementById('expCategory');
            const descIn = document.getElementById('expDesc');
            const dateIn = document.getElementById('expDate');

            const val = parseFloat(amtIn.value);
            const cat = catIn.value;
            const desc = descIn.value;
            const date = dateIn.value;

            if (isNaN(val) || val <= 0) {
                alert('Please enter a valid amount');
                return;
            }

            if (monthlyBudget === 0) {
                alert('Please set a monthly budget first!');
                toggleBudgetModal(true);
                return;
            }

            const now = new Date();
            let hours = now.getHours();
            let minutes = now.getMinutes().toString().padStart(2, '0');
            let ampm = hours >= 12 ? 'PM' : 'AM';
            hours = hours % 12 || 12;
            const timeStr = `${hours}:${minutes} ${ampm}`;

            if (USE_BACKEND && currentUserId) {
                fetch(`${API_BASE_URL}/transactions/${currentUserId}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        categoryName: cat,
                        description: desc,
                        amount: val,
                        transactionDate: date,
                        transactionTime: timeStr
                    })
                })
                .then(res => res.json())
                .then(data => {
                    transactions.unshift({
                        desc: desc,
                        cat: cat,
                        amt: val,
                        date: date,
                        time: timeStr,
                        emoji: categoryConfig[cat]?.emoji || '📂',
                        id: data.id
                    });

                    if (!categoryConfig[cat].amount) {
                        categoryConfig[cat].amount = 0;
                    }
                    categoryConfig[cat].amount += val;

                    updateChartData();
                    updateStats();
                    renderLegend();
                    renderTable();

                    amtIn.value = '';
                    descIn.value = '';
                    descIn.focus();
                })
                .catch(err => {
                    console.error('Error adding transaction:', err);
                    alert('Error adding transaction');
                });
            } else {
                transactions.unshift({
                    desc: desc,
                    cat: cat,
                    amt: val,
                    date: date,
                    time: timeStr,
                    emoji: categoryConfig[cat]?.emoji || '📂'
                });

                categoryConfig[cat].amount += val;
                saveToStorage();
                updateChartData();
                updateStats();
                renderLegend();
                renderTable();

                amtIn.value = '';
                descIn.value = '';
                descIn.focus();
            }
        });
    }

    const todayElement = document.getElementById('expDate');
    if (todayElement) {
        todayElement.value = new Date().toISOString().split('T')[0];
    }
});

// ========== INITIALIZATION ON PAGE LOAD ==========
window.addEventListener('DOMContentLoaded', function() {
    console.log('🚀 Wallet app initializing...');
    const savedUser = getCurrentUser();
    
    if (savedUser) {
        console.log('✅ User found:', savedUser.email);
        currentUser = savedUser;
        // Correctly maps saved fallback IDs whether returned as data.user.id or data.user.userId
        currentUserId = savedUser.id || savedUser.userId;
        
        if (USE_BACKEND && currentUserId) {
            console.log('📡 Loading data from backend...');
            loadDataFromBackend(currentUserId);
        } else {
            console.log('💾 Loading data from localStorage...');
            const userData = loadUserData(savedUser.email);
            if (userData) {
                monthlyBudget = userData.budget || 0;
                transactions = userData.transactions || [];
                categoryConfig = userData.categories || JSON.parse(JSON.stringify(defaultCategories));
            }
            updateCurrentMonth();
            updateStats();
            updateChartData();
            renderLegend();
            renderTable();
        }
        
        updateHeaderUser();
        showDashboard();
    } else {
        console.log('❌ No user found, showing login screen');
        showLoginScreen();
    }
});