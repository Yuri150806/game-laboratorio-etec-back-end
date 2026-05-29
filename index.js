const express = require('express');
const cors = require('cors');
const db = require('./db'); 

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());

// Rota de teste para verificar se o servidor está respondendo
app.get('/api/status', (req, res) => {
    res.json({ mensagem: "Backend do Game conectado com sucesso!" });
});

// Rota de login usando os campos do script do Rafa (email e senha_hash)
app.post('/api/login', async (req, res) => {
    const { email, senha } = req.body;
    try {
        const [rows] = await db.query('SELECT * FROM usuarios WHERE email = ?', [email]);
        
        if (rows.length === 0) {
            return res.status(401).json({ autorizado: false, mensagem: "Usuário não encontrado." });
        }

        const usuario = rows[0];
        if (usuario.senha_hash === senha) {
            res.json({ autorizado: true, tipo: usuario.tipo_usuario, mensagem: "Login realizado!" });
        } else {
            res.status(401).json({ autorizado: false, mensagem: "Senha incorreta." });
        }
    } catch (error) {
        res.status(500).json({ erro: error.message });
    }
});

// ROTA REAL DE CADASTRO (Adicionada para funcionar com o formulário "Criar Conta")
app.post('/api/cadastro', async (req, res) => {
    const { nome, email, senha, tipo_usuario } = req.body;
    try {
        // Insere o novo usuário usando a estrutura exata do banco do Rafa
        const querySQL = 'INSERT INTO usuarios (nome, email, senha_hash, tipo_usuario, ativo) VALUES (?, ?, ?, ?, 1)';
        await db.query(querySQL, [nome, email, senha, tipo_usuario || 'aluno']);
        
        res.status(201).json({ mensagem: "Usuário registrado com sucesso!" });
    } catch (error) {
        // Se tentar cadastrar um email que já existe
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({ mensagem: "Este email já está cadastrado." });
        }
        res.status(500).json({ erro: error.message });
    }
});

// ROTA TEMPORÁRIA PARA CRIAR OS USUÁRIOS DE TESTE DIRETO NO BANCO
app.get('/api/criar-usuarios-teste', async (req, res) => {
    try {
        // Insere o aluno
        await db.query(`
            INSERT INTO usuarios (nome, email, senha_hash, tipo_usuario, ativo) 
            VALUES ('Yuri Aluno', 'aluno@etec.com', '123456', 'aluno', 1)
            ON DUPLICATE KEY UPDATE nome=nome;
        `);

        // Insere o professor
        await db.query(`
            INSERT INTO usuarios (nome, email, senha_hash, tipo_usuario, ativo) 
            VALUES ('Rafa Professor', 'professor@etec.com', '123456', 'professor', 1)
            ON DUPLICATE KEY UPDATE nome=nome;
        `);

        res.json({ mensagem: "Usuários de teste criados com sucesso no banco!" });
    } catch (error) {
        res.status(500).json({ erro: error.message });
    }
});

// =====================================================
// ROTA: BUSCAR PERGUNTAS E ALTERNATIVAS DO JOGO
// =====================================================
app.get('/api/perguntas/:id_modo', async (req, res) => {
    const { id_modo } = req.params;

    try {
        // 1. CONSULTA REAL (Vai funcionar na máquina do Rafa ou quando tiver MySQL)
        // Busca as perguntas daquele modo de jogo específico
        const [perguntas] = await db.query(
            'SELECT * FROM perguntas WHERE id_modo = ? AND ativa = 1', 
            [id_modo]
        );

        if (perguntas.length > 0) {
            // Para cada pergunta encontrada, busca suas alternativas e dicas
            const listaCompleta = await Promise.all(perguntas.map(async (pergunta) => {
                const [alternativas] = await db.query(
                    'SELECT id_alternativa, texto, imagem_url, correta FROM alternativas WHERE id_pergunta = ? ORDER BY ordem',
                    [pergunta.id_pergunta]
                );
                
                const [dicas] = await db.query(
                    'SELECT texto_dica FROM dicas WHERE id_pergunta = ?',
                    [pergunta.id_pergunta]
                );

                return {
                    id_pergunta: pergunta.id_pergunta,
                    enunciado: pergunta.enunciado,
                    tipo_pergunta: pergunta.tipo_pergunta,
                    pontuacao: pergunta.pontuacao,
                    imagem_url: pergunta.imagem_url,
                    dica: dicas[0] ? dicas[0].texto_dica : null,
                    alternativas: alternativas
                };
            }));

            return res.json(listaCompleta);
        }

        // Se cair aqui, o banco respondeu vazio (ou não existe), então joga o Mock Simulador
        throw new Error("Banco de dados não conectado ou vazio. Usando dados simulados.");

    } catch (error) {
        console.log("Aviso: " + error.message + " -> Carregando perguntas simuladas para teste.");
        
        // 2. RETORNO SIMULADO (MOCK) - Para você testar no seu PC sem MySQL
        // Criando perguntas de Química/Laboratório de exemplo
        const perguntasSimuladas = [
            {
                id_pergunta: 1,
                enunciado: "Qual dos seguintes equipamentos de laboratório é mais adequado para medir volumes precisos de líquidos?",
                tipo_pergunta: "multipla_escolha",
                pontuacao: 10,
                imagem_url: null,
                dica: "Tem um formato cilíndrico longo com marcações de graduação de cima a baixo.",
                alternativas: [
                    { id_alternativa: 1, texto: "Bureta", correta: true },
                    { id_alternativa: 2, texto: "Béquer", correta: false },
                    { id_alternativa: 3, texto: "Erlermeyer", correta: false },
                    { id_alternativa: 4, texto: "Tubo de ensaio", correta: false }
                ]
            },
            {
                id_pergunta: 2,
                enunciado: "O que significa a sigla EPI no ambiente de laboratório?",
                tipo_pergunta: "multipla_escolha",
                pontuacao: 10,
                imagem_url: null,
                dica: "Garante a sua proteção física contra acidentes com reagentes.",
                alternativas: [
                    { id_alternativa: 5, texto: "Equipamento de Proteção Individual", correta: true },
                    { id_alternativa: 6, texto: "Elemento Químico Proibido", correta: false },
                    { id_alternativa: 7, texto: "Estrutura Padrão de Insumos", correta: false },
                    { id_alternativa: 8, texto: "Evaporador de Pressão Interna", correta: false }
                ]
            }
        ];

        res.json(perguntasSimuladas);
    }
});

// =====================================================
// ROTA: SALVAR RESULTADO DA PARTIDA (PONTUAÇÃO / RANKING)
// =====================================================
app.post('/api/partidas', async (req, res) => {
    const { id_usuario, id_modo, pontuacao_total, quantidade_acertos, quantidade_erros } = req.body;

    try {
        // CONSULTA REAL (Vai rodar com o MySQL do Rafa ativo)
        const querySQL = `
            INSERT INTO partidas (id_usuario, id_modo, pontuacao_total, quantidade_acertos, quantidade_erros, data_partida) 
            VALUES (?, ?, ?, ?, ?, NOW())
        `;
        await db.query(querySQL, [id_usuario || 1, id_modo || 1, pontuacao_total, quantidade_acertos, quantidade_erros]);

        return res.status(201).json({ mensagem: "Pontuação salva no banco de dados com sucesso!" });

    } catch (error) {
        console.log("Aviso: Banco não conectado. Simulando salvamento de pontuação.");

        // RETORNO SIMULADO (MOCK) - Para o jogo rodar no seu PC de boa
        return res.status(201).json({
            mensagem: "Pontuação enviada com sucesso! (Modo Simulado Ativo)",
            dados_recebidos: {
                id_usuario: id_usuario || "Yuri Aluno",
                pontuacao: pontuacao_total,
                acertos: quantidade_acertos,
                erros: quantidade_erros
            }
        });
    }
});

// =====================================================
// ROTA: RANKING GERAL (Para a tela Ranking.jsx)
// =====================================================
app.get('/api/ranking', async (req, res) => {
    try {
        // Consulta real: Pega os maiores scores agrupados por usuário
        const [ranking] = await db.query(`
            SELECT u.nome, MAX(p.pontuacao_total) as maior_pontuacao 
            FROM partidas p
            JOIN usuarios u ON p.id_usuario = u.id_usuario
            GROUP BY u.id_usuario
            ORDER BY maior_pontuacao DESC
            LIMIT 10
        `);

        if (ranking.length > 0) return res.json(ranking);
        throw new Error("Sem dados no banco.");

    } catch (error) {
        console.log("Aviso: Carregando ranking simulado.");
        // Retorno Simulado para o Front renderizar o pódio lindamente
        const rankingSimulado = [
            { nome: "Yuri Suzuki", maior_pontuacao: 250 },
            { nome: "Rafael Silva", maior_pontuacao: 230 },
            { nome: "Ana Oliveira", maior_pontuacao: 190 },
            { nome: "Gabriel Santos", maior_pontuacao: 150 }
        ];
        res.json(rankingSimulado);
    }
});

// =====================================================
// ROTA: HISTÓRICO DO ALUNO (Para a tela Desempenho.jsx)
// =====================================================
app.get('/api/desempenho/:id_usuario', async (req, res) => {
    const { id_usuario } = req.params;
    try {
        const [historico] = await db.query(
            'SELECT pontuacao_total, quantidade_acertos, quantidade_erros, data_partida FROM partidas WHERE id_usuario = ? ORDER BY data_partida DESC',
            [id_usuario]
        );

        if (historico.length > 0) return res.json(historico);
        throw new Error("Sem histórico.");

    } catch (error) {
        console.log("Aviso: Carregando histórico simulado do aluno.");
        // Mock de partidas anteriores para gerar gráficos ou tabelas no front
        const historicoSimulado = [
            { pontuacao_total: 80, quantidade_acertos: 8, quantidade_erros: 2, data_partida: "2026-05-28T14:30:00Z" },
            { pontuacao_total: 100, quantidade_acertos: 10, quantidade_erros: 0, data_partida: "2026-05-27T10:15:00Z" },
            { pontuacao_total: 50, quantidade_acertos: 5, quantidade_erros: 5, data_partida: "2026-05-25T19:40:00Z" }
        ];
        res.json(historicoSimulado);
    }
});

// =====================================================
// ROTA: GERENCIAR ALUNOS (Para a tela GerenciarAlunos.jsx do Professor)
// =====================================================
app.get('/api/professor/alunos', async (req, res) => {
    try {
        const [alunos] = await db.query("SELECT id_usuario, nome, email, ativo FROM usuarios WHERE tipo_usuario = 'aluno'");
        if (alunos.length > 0) return res.json(alunos);
        throw new Error("Sem alunos cadastrados.");
    } catch (error) {
        console.log("Aviso: Carregando lista simulada de alunos para o Professor.");
        // Dados para o painel de controle do professor
        const alunosSimulados = [
            { id_usuario: 1, nome: "Yuri Aluno", email: "aluno@etec.com", ativo: 1 },
            { id_usuario: 3, nome: "Ana Clara", email: "ana.clara@etec.com", ativo: 1 },
            { id_usuario: 4, nome: "Lucas Andrade", email: "lucas@etec.com", ativo: 0 } // Aluno desativado/banido
        ];
        res.json(alunosSimulados);
    }
});

// =====================================================
// ROTA: PROFESSOR CADASTRAR NOVA PERGUNTA
// =====================================================
app.post('/api/professor/perguntas', async (req, res) => {
    const { enunciado, tipo_pergunta, pontuacao, id_modo, id_professor_criador } = req.body;
    try {
        const querySQL = `
            INSERT INTO perguntas (enunciado, tipo_pergunta, pontuacao, id_modo, id_professor_criador, ativa) 
            VALUES (?, ?, ?, ?, ?, 1)
        `;
        const [result] = await db.query(querySQL, [enunciado, tipo_pergunta || 'multipla_escolha', pontuacao || 10, id_modo || 1, id_professor_criador || 1]);
        
        return res.status(201).json({ mensagem: "Pergunta cadastrada com sucesso!", id_pergunta: result.insertId });
    } catch (error) {
        console.log("Aviso: Banco não conectado. Simulando cadastro de pergunta.");
        return res.status(201).json({
            mensagem: "Pergunta cadastrada com sucesso! (Modo Simulado Ativo)",
            dado_inserido: { enunciado, id_modo }
        });
    }
});

// =====================================================
// ROTA: PROFESSOR DELETAR/DESATIVAR PERGUNTA
// =====================================================
app.delete('/api/professor/perguntas/:id_pergunta', async (req, res) => {
    const { id_pergunta } = req.params;
    try {
        // Em vez de apagar e quebrar o histórico de partidas, mudamos o status para desativada (ativa = 0)
        await db.query("UPDATE perguntas SET ativa = 0 WHERE id_pergunta = ?", [id_pergunta]);
        return res.json({ mensagem: "Pergunta desativada com sucesso no banco!" });
    } catch (error) {
        console.log("Aviso: Banco não conectado. Simulando exclusão de pergunta.");
        return res.json({ mensagem: `Pergunta ${id_pergunta} desativada com sucesso! (Modo Simulado)` });
    }
});

app.listen(PORT, () => {
    console.log(`Servidor rodando com sucesso na porta ${PORT}`);
});