const { db, admin } = require('./firebase-config');
require('dotenv').config();

// Initialize Firestore collections
async function initializeDatabase() {
    try {
        console.log('✅ Firebase Firestore initialized and ready to use');
        return true;
    } catch (error) {
        console.error('❌ Error initializing Firebase:', error);
        return false;
    }
}

// Pool-like interface to work with existing server.js code
const pool = {
    query: async (sql, params = []) => {
        try {
            // Parse SQL to determine operation type
            const sqlUpper = sql.toUpperCase().trim();
            
            if (sqlUpper.includes('INSERT INTO')) {
                return await handleInsert(sql, params);
            } else if (sqlUpper.includes('UPDATE')) {
                return await handleUpdate(sql, params);
            } else if (sqlUpper.includes('DELETE FROM')) {
                return await handleDelete(sql, params);
            } else if (sqlUpper.includes('SELECT')) {
                return await handleSelect(sql, params);
            } else {
                throw new Error(`Unsupported SQL operation: ${sql}`);
            }
        } catch (error) {
            console.error('Firebase Query Error:', error);
            throw error;
        }
    }
};

// ========== INSERT OPERATIONS ==========
async function handleInsert(sql, params) {
    // INSERT INTO users (email, name) VALUES ($1, $2)
    const tableMatch = sql.match(/INSERT INTO\s+(\w+)\s*\(/i);
    const table = tableMatch ? tableMatch[1] : null;
    
    if (!table) throw new Error('Could not determine table from INSERT statement');

    const fieldsMatch = sql.match(/\((.*?)\)\s*VALUES/i);
    const fields = fieldsMatch ? fieldsMatch[1].split(',').map(f => f.trim()) : [];

    const docData = {};
    fields.forEach((field, index) => {
        docData[field] = params[index];
    });

    // Add timestamps
    docData.created_at = new Date().toISOString();
    docData.updated_at = new Date().toISOString();

    try {
        const docRef = await db.collection(table).add(docData);
        return {
            rows: [{
                id: docRef.id,
                ...docData
            }]
        };
    } catch (error) {
        console.error(`Firebase INSERT into ${table} failed:`, error);
        throw error;
    }
}

// ========== UPDATE OPERATIONS ==========
async function handleUpdate(sql, params) {
    // UPDATE users SET name = $1, email = $2 WHERE id = $3
    const tableMatch = sql.match(/UPDATE\s+(\w+)\s+SET/i);
    const table = tableMatch ? tableMatch[1] : null;

    if (!table) throw new Error('Could not determine table from UPDATE statement');

    const setMatch = sql.match(/SET\s+(.*?)\s+WHERE/i);
    const setClause = setMatch ? setMatch[1] : '';
    const whereMatch = sql.match(/WHERE\s+(\w+)\s*=\s*\$(\d+)/i);
    const whereField = whereMatch ? whereMatch[1] : 'id';
    const whereParamIndex = whereMatch ? parseInt(whereMatch[2]) - 1 : 0;
    const whereValue = params[whereParamIndex];

    const updates = {};
    const setParts = setClause.split(',').map(s => s.trim());
    let paramIndex = 0;

    setParts.forEach(part => {
        const [field] = part.split('=').map(s => s.trim());
        if (field && paramIndex < params.length - 1) {
            updates[field] = params[paramIndex];
            paramIndex++;
        }
    });

    updates.updated_at = new Date().toISOString();

    try {
        const querySnapshot = await db.collection(table)
            .where(whereField, '==', whereValue)
            .get();

        if (querySnapshot.empty) {
            return { rows: [] };
        }

        const updatePromises = querySnapshot.docs.map(doc =>
            db.collection(table).doc(doc.id).update(updates)
        );

        await Promise.all(updatePromises);

        return {
            rows: [{ ...updates, [whereField]: whereValue }]
        };
    } catch (error) {
        console.error(`Firebase UPDATE in ${table} failed:`, error);
        throw error;
    }
}

// ========== DELETE OPERATIONS ==========
async function handleDelete(sql, params) {
    // DELETE FROM users WHERE id = $1
    const tableMatch = sql.match(/DELETE FROM\s+(\w+)/i);
    const table = tableMatch ? tableMatch[1] : null;

    if (!table) throw new Error('Could not determine table from DELETE statement');

    const whereMatch = sql.match(/WHERE\s+(\w+)\s*=\s*\$(\d+)/i);
    const whereField = whereMatch ? whereMatch[1] : 'id';
    const whereParamIndex = whereMatch ? parseInt(whereMatch[2]) - 1 : 0;
    const whereValue = params[whereParamIndex];

    try {
        const querySnapshot = await db.collection(table)
            .where(whereField, '==', whereValue)
            .get();

        if (querySnapshot.empty) {
            return { rows: [] };
        }

        const deletePromises = querySnapshot.docs.map(doc =>
            db.collection(table).doc(doc.id).delete()
        );

        await Promise.all(deletePromises);

        return { rows: [] };
    } catch (error) {
        console.error(`Firebase DELETE from ${table} failed:`, error);
        throw error;
    }
}

// ========== SELECT OPERATIONS ==========
async function handleSelect(sql, params) {
    // SELECT * FROM users WHERE email = $1
    // SELECT * FROM transactions WHERE user_id = $1 AND month = $2
    // SELECT COUNT(*) FROM users
    
    const tableMatch = sql.match(/FROM\s+(\w+)/i);
    const table = tableMatch ? tableMatch[1] : null;

    if (!table) throw new Error('Could not determine table from SELECT statement');

    try {
        let query = db.collection(table);

        // Parse WHERE conditions
        const whereMatches = sql.match(/WHERE\s+(.*?)(?:\s+ORDER|\s+LIMIT|$)/i);
        if (whereMatches) {
            const conditions = whereMatches[1];
            const conditionParts = conditions.split(/\s+AND\s+/i);

            let paramIndex = 0;
            conditionParts.forEach(condition => {
                const match = condition.match(/(\w+)\s*=\s*\$(\d+)/i);
                if (match) {
                    const field = match[1];
                    const paramNum = parseInt(match[2]) - 1;
                    query = query.where(field, '==', params[paramNum]);
                }
            });
        }

        // Parse ORDER BY
        const orderMatch = sql.match(/ORDER BY\s+(\w+)\s+(ASC|DESC)?/i);
        if (orderMatch) {
            const field = orderMatch[1];
            const direction = orderMatch[2] ? orderMatch[2].toLowerCase() : 'asc';
            query = query.orderBy(field, direction);
        }

        // Parse LIMIT
        const limitMatch = sql.match(/LIMIT\s+(\d+)/i);
        if (limitMatch) {
            const limit = parseInt(limitMatch[1]);
            query = query.limit(limit);
        }

        const querySnapshot = await query.get();
        const rows = [];

        querySnapshot.forEach(doc => {
            rows.push({
                id: doc.id,
                ...doc.data()
            });
        });

        return { rows };
    } catch (error) {
        console.error(`Firebase SELECT from ${table} failed:`, error);
        throw error;
    }
}

// ========== MIGRATION HELPERS ==========
async function migrateFromSQLite(sqlitePool) {
    console.log('🔄 Starting migration from SQLite to Firebase...');
    
    try {
        // Migrate users
        const usersResult = await sqlitePool.query('SELECT * FROM users');
        for (const user of usersResult.rows) {
            await db.collection('users').doc(user.id.toString()).set(user);
        }
        console.log(`✅ Migrated ${usersResult.rows.length} users`);

        // Migrate budgets
        const budgetsResult = await sqlitePool.query('SELECT * FROM budgets');
        for (const budget of budgetsResult.rows) {
            await db.collection('budgets').doc(budget.id.toString()).set(budget);
        }
        console.log(`✅ Migrated ${budgetsResult.rows.length} budgets`);

        // Migrate categories
        const categoriesResult = await sqlitePool.query('SELECT * FROM categories');
        for (const category of categoriesResult.rows) {
            await db.collection('categories').doc(category.id.toString()).set(category);
        }
        console.log(`✅ Migrated ${categoriesResult.rows.length} categories`);

        // Migrate transactions
        const transactionsResult = await sqlitePool.query('SELECT * FROM transactions');
        for (const transaction of transactionsResult.rows) {
            await db.collection('transactions').doc(transaction.id.toString()).set(transaction);
        }
        console.log(`✅ Migrated ${transactionsResult.rows.length} transactions`);

        console.log('✅ Migration completed successfully!');
    } catch (error) {
        console.error('❌ Migration failed:', error);
        throw error;
    }
}

module.exports = { pool, initializeDatabase, migrateFromSQLite };
