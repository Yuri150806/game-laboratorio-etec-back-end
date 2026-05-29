const mysql = require('mysql2');

const pool = mysql.createPool({
    host: 'localhost',       
    user: 'root',            
    password: '',            // Se você usa uma senha no seu MySQL, coloque ela aqui dentro das aspas!
    database: 'laboratorio_game', // Nome exato do banco que o Rafa criou no script
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

module.exports = pool.promise();