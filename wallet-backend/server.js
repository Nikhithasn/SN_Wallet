const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
require('dotenv').config();

// Initialize Firebase Firestore for database
const { pool, initializeDatabase } = require('./db-firebase');
const { db, admin } = require('./firebase-config');

const app = express();

// Middleware
app.use(cors());
app.use(bodyParser.json());

// Serve static files from wallet folder
app.use(express.static(path.join(__dirname, '../wallet')));

// ========== UTILITY FUNCTIONS ==========
function getCurrentMonth() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

// ========== USER MANAGEMENT ENDPOINTS ==========

// Login/Register user
app.post('/api/auth/login', async (req, res) => {
    try {
        const { name, email } = req.body;

        if (!name || !email) {
            return res.status(400).json({ error: 'Name and email are required' });
        }

        // Query Firestore for existing user by email
        const usersRef = db.collection('users');
        const snapshot = await usersRef.where('email', '==', email).limit(1).get();

        let userId;
        let userData;

        if (!snapshot.empty) {
            // Update existing user
            const userDoc = snapshot.docs[0];
            userId = userDoc.id;
            userData = { name, email, updated_at: admin.firestore.FieldValue.serverTimestamp() };
            await usersRef.doc(userId).update(userData);
        } else {
            // Create new user document
            const newUserRef = usersRef.doc(); // Generates a unique ID
            userId = newUserRef.id;
            userData = {
                email,
                name,
                created_at: admin.firestore.FieldValue.serverTimestamp(),
                updated_at: admin.firestore.FieldValue.serverTimestamp()
            };
            await newUserRef.set(userData);

            // Initialize default categories for new user inside a sub-collection
            const defaultCategories = [
                { name: 'Food', emoji: '🍔', color: '#14b8a6', is_default: true },
                { name: 'Transport', emoji: '🚗', color: '#f59e0b', is_default: true },
                { name: 'Entertainment', emoji: '🎬', color: '#ef4444', is_default: true },
                { name: 'Shopping', emoji: '🛍️', color: '#ec4899', is_default: true },
                { name: 'Bills', emoji: '📦', color: '#8b5cf6', is_default: true }
            ];

            const batch = db.batch();
            defaultCategories.forEach((cat) => {
                const catRef = db.collection('categories').doc();
                batch.set(catRef, {
                    ...cat,
                    user_id: userId,
                    created_at: admin.firestore.FieldValue.serverTimestamp(),
                    updated_at: admin.firestore.FieldValue.serverTimestamp()
                });
            });
            await batch.commit();
        }

        res.json({ 
            success: true, 
            user: { 
                id: userId, 
                name: name, 
                email: email 
            } 
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Login failed' });
    }
});

// Get user profile
app.get('/api/user/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        const doc = await db.collection('users').doc(userId).get();

        if (!doc.exists) {
            return res.status(404).json({ error: 'User not found' });
        }

        res.json({ id: doc.id, ...doc.data() });
    } catch (error) {
        console.error('Error fetching user:', error);
        res.status(500).json({ error: 'Failed to fetch user' });
    }
});

// Get all users (for recent users list)
app.get('/api/users', async (req, res) => {
    try {
        const snapshot = await db.collection('users')
            .orderBy('updated_at', 'desc')
            .limit(10)
            .get();

        const users = [];
        snapshot.forEach(doc => {
            users.push({ id: doc.id, ...doc.data() });
        });

        res.json(users);
    } catch (error) {
        console.error('Error fetching users:', error);
        res.status(500).json({ error: 'Failed to fetch users' });
    }
});

// ========== BUDGET ENDPOINTS ==========

// Get or set budget
app.post('/api/budget/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        const { amount } = req.body;
        const month = getCurrentMonth();

        if (amount === undefined) {
            return res.status(400).json({ error: 'Amount is required' });
        }

        // Use a composite document ID format: "userId_month" to enforce a unique single budget entry per month
        const budgetId = `${userId}_${month}`;
        const budgetRef = db.collection('budgets').doc(budgetId);
        
        const budgetData = {
            user_id: userId,
            month: month,
            amount: parseFloat(amount),
            updated_at: admin.firestore.FieldValue.serverTimestamp()
        };

        await budgetRef.set(budgetData, { merge: true });

        res.json({ id: budgetId, ...budgetData });
    } catch (error) {
        console.error('Budget error:', error);
        res.status(500).json({ error: 'Failed to save budget' });
    }
});

// Get current month budget
app.get('/api/budget/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        const month = getCurrentMonth();
        const budgetId = `${userId}_${month}`;

        const doc = await db.collection('budgets').doc(budgetId).get();

        if (!doc.exists) {
            return res.json({ amount: 0, month });
        }

        res.json(doc.data());
    } catch (error) {
        console.error('Error fetching budget:', error);
        res.status(500).json({ error: 'Failed to fetch budget' });
    }
});

// ========== CATEGORY ENDPOINTS ==========

// Get all categories for user
app.get('/api/categories/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        const currentMonth = getCurrentMonth();

        // 1. Get all categories belonging to the user
        const categoriesSnapshot = await db.collection('categories')
            .where('user_id', '==', userId)
            .get();

        const categories = [];
        categoriesSnapshot.forEach(doc => {
            categories.push({ id: doc.id, ...doc.data() });
        });

        // Sort programmatically like your SQL query: is_default DESC, name ASC
        categories.sort((a, b) => {
            if (b.is_default !== a.is_default) return (b.is_default ? 1 : 0) - (a.is_default ? 1 : 0);
            return a.name.localeCompare(b.name);
        });

        // 2. Fetch total transactions spent per category for the current month
        const categoriesWithAmounts = await Promise.all(
            categories.map(async (cat) => {
                const txSnapshot = await db.collection('transactions')
                    .where('category_id', '==', cat.id)
                    .where('month', '==', currentMonth)
                    .get();

                let total = 0;
                txSnapshot.forEach(doc => {
                    total += parseFloat(doc.data().amount || 0);
                });

                return {
                    ...cat,
                    amount: total
                };
            })
        );

        res.json(categoriesWithAmounts);
    } catch (error) {
        console.error('Error fetching categories:', error);
        res.status(500).json({ error: 'Failed to fetch categories' });
    }
});

// Create new category
app.post('/api/categories/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        const { name, emoji = '📂', color } = req.body;

        if (!name || !color) {
            return res.status(400).json({ error: 'Name and color are required' });
        }

        // Check if unique category name check is needed
        const checkDuplicate = await db.collection('categories')
            .where('user_id', '==', userId)
            .where('name', '==', name)
            .limit(1)
            .get();

        if (!checkDuplicate.empty) {
            return res.status(400).json({ error: 'Category already exists' });
        }

        const newCatRef = db.collection('categories').doc();
        const newCategory = {
            user_id: userId,
            name,
            emoji,
            color,
            is_default: false,
            created_at: admin.firestore.FieldValue.serverTimestamp(),
            updated_at: admin.firestore.FieldValue.serverTimestamp()
        };

        await newCatRef.set(newCategory);
        res.status(201).json({ id: newCatRef.id, ...newCategory });
    } catch (error) {
        console.error('Error creating category:', error);
        res.status(500).json({ error: 'Failed to create category' });
    }
});

// Update category
app.put('/api/categories/:userId/:categoryId', async (req, res) => {
    try {
        const { userId, categoryId } = req.params;
        const { name, emoji, color } = req.body;

        const catRef = db.collection('categories').doc(categoryId);
        const doc = await catRef.get();

        if (!doc.exists || doc.data().user_id !== userId) {
            return res.status(404).json({ error: 'Category not found' });
        }

        const updates = { updated_at: admin.firestore.FieldValue.serverTimestamp() };
        if (name !== undefined) updates.name = name;
        if (emoji !== undefined) updates.emoji = emoji;
        if (color !== undefined) updates.color = color;

        await catRef.update(updates);
        const updatedDoc = await catRef.get();

        res.json({ id: updatedDoc.id, ...updatedDoc.data() });
    } catch (error) {
        console.error('Error updating category:', error);
        res.status(500).json({ error: 'Failed to update category' });
    }
});

// Delete category
app.delete('/api/categories/:userId/:categoryId', async (req, res) => {
    try {
        const { userId, categoryId } = req.params;

        const catRef = db.collection('categories').doc(categoryId);
        const doc = await catRef.get();

        if (!doc.exists || doc.data().user_id !== userId) {
            return res.status(404).json({ error: 'Category not found' });
        }

        const categoryName = doc.data().name;

        // Delete all associated transactions with this category
        const txSnapshot = await db.collection('transactions')
            .where('category_id', '==', categoryId)
            .get();

        const batch = db.batch();
        txSnapshot.forEach(txDoc => {
            batch.delete(txDoc.ref);
        });
        
        // Delete category document itself
        batch.delete(catRef);
        await batch.commit();

        res.json({ success: true, message: `Category "${categoryName}" deleted` });
    } catch (error) {
        console.error('Error deleting category:', error);
        res.status(500).json({ error: 'Failed to delete category' });
    }
});

// ========== TRANSACTION ENDPOINTS ==========

// Get transactions for current month
app.get('/api/transactions/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        const { date } = req.query;
        const month = getCurrentMonth();

        let query = db.collection('transactions')
            .where('user_id', '==', userId)
            .where('month', '==', month);

        if (date) {
            query = query.where('transaction_date', '==', date);
        }

        const snapshot = await query.get();
        let transactions = [];

        snapshot.forEach(doc => {
            transactions.push({ id: doc.id, ...doc.data() });
        });

        // Fetch categories dynamically to match the JOIN statement on your SQL database setup
        const populatedTransactions = await Promise.all(
            transactions.map(async (tx) => {
                const catDoc = await db.collection('categories').doc(tx.category_id).get();
                const catData = catDoc.exists ? catDoc.data() : { name: 'Unknown', emoji: '❓' };
                return {
                    id: tx.id,
                    description: tx.description,
                    amount: tx.amount,
                    date: tx.transaction_date,
                    time: tx.transaction_time,
                    category: catData.name,
                    emoji: catData.emoji
                };
            })
        );

        // Sort transactions manually by date desc, time desc
        populatedTransactions.sort((a, b) => {
            const dateCompare = b.date.localeCompare(a.date);
            if (dateCompare !== 0) return dateCompare;
            return (b.time || '').localeCompare(a.time || '');
        });

        res.json(populatedTransactions);
    } catch (error) {
        console.error('Error fetching transactions:', error);
        res.status(500).json({ error: 'Failed to fetch transactions' });
    }
});

// Add transaction
app.post('/api/transactions/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        const { categoryName, description, amount, transactionDate, transactionTime } = req.body;

        if (!categoryName || !description || !amount || !transactionDate) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        // Get category reference matching name
        const catSnapshot = await db.collection('categories')
            .where('user_id', '==', userId)
            .where('name', '==', categoryName)
            .limit(1)
            .get();

        if (catSnapshot.empty) {
            return res.status(400).json({ error: 'Category not found' });
        }

        const categoryId = catSnapshot.docs[0].id;
        const month = getCurrentMonth();

        const txRef = db.collection('transactions').doc();
        const newTransaction = {
            user_id: userId,
            category_id: categoryId,
            description,
            amount: parseFloat(amount),
            transaction_date: transactionDate,
            transaction_time: transactionTime,
            month,
            created_at: admin.firestore.FieldValue.serverTimestamp()
        };

        await txRef.set(newTransaction);
        res.status(201).json({ id: txRef.id, ...newTransaction });
    } catch (error) {
        console.error('Error adding transaction:', error);
        res.status(500).json({ error: 'Failed to add transaction' });
    }
});

// Delete transaction
app.delete('/api/transactions/:userId/:transactionId', async (req, res) => {
    try {
        const { userId, transactionId } = req.params;

        const txRef = db.collection('transactions').doc(transactionId);
        const doc = await txRef.get();

        if (!doc.exists || doc.data().user_id !== userId) {
            return res.status(404).json({ error: 'Transaction not found' });
        }

        await txRef.delete();
        res.json({ success: true, message: 'Transaction deleted' });
    } catch (error) {
        console.error('Error deleting transaction:', error);
        res.status(500).json({ error: 'Failed to delete transaction' });
    }
});

// Get dashboard stats
// ========== FIXED DASHBOARD STATS ENDPOINT ==========
app.get('/api/stats/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        const month = getCurrentMonth();
        const today = new Date().toISOString().split('T')[0];

        // 1. Get transactions for the current month
        const monthlySnapshot = await db.collection('transactions')
            .where('user_id', '==', userId)
            .where('month', '==', month)
            .get();

        let totalSpent = 0;
        let todaySpent = 0;
        let todayCount = 0;

        monthlySnapshot.forEach(doc => {
            const data = doc.data();
            
            // CRITICAL FIX: Force convert the transaction amount string safely into a floating-point number
            const txAmount = parseFloat(data.amount);
            
            // Check to ensure the value is a valid numeric value before calculating
            if (!isNaN(txAmount)) {
                totalSpent += txAmount;

                if (data.transaction_date === today) {
                    todaySpent += txAmount;
                    todayCount++;
                }
            }
        });

        // 2. Get current budget
        const budgetId = `${userId}_${month}`;
        const budgetDoc = await db.collection('budgets').doc(budgetId).get();
        
        // CRITICAL FIX: Force convert the budget amount safely into a number as well
        const budget = budgetDoc.exists ? parseFloat(budgetDoc.data().amount || 0) : 0;

        res.json({
            totalSpent: parseFloat(totalSpent.toFixed(2)),
            todaySpent: parseFloat(todaySpent.toFixed(2)),
            todayCount: parseInt(todayCount, 10),
            budget: isNaN(budget) ? 0 : budget,
            remaining: isNaN(budget) ? 0 : Math.max(0, budget - totalSpent)
        });
    } catch (error) {
        console.error('Error fetching stats:', error);
        res.status(500).json({ error: 'Failed to fetch stats' });
    }
});
// ========== INITIALIZATION ==========
const PORT = process.env.PORT || 5000;

app.listen(PORT, '0.0.0.0', () => {
    console.log(`✅ Firebase Backend Server running on http://0.0.0.0:${PORT}`);
});