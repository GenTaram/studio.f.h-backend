// server.js
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcrypt'); 
require('dotenv').config(); // .env 파일 읽기
const { Pool } = require('pg'); // PostgreSQL 연결 도구

const app = express();
const port = process.env.PORT || 5000;

// 프론트엔드(React)에서 오는 요청을 허락해주는 설정
app.use(cors());
app.use(express.json());

// DB 연결 설정
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false // 클라우드 DB 연결 시 필수 설정
  }
});

// DB 연결 테스트
pool.connect((err, client, release) => {
  if (err) {
    return console.error('DB 연결 실패 ㅠㅠ 에러를 확인하세요:', err.stack);
  }
  console.log('✅ PostgreSQL(Neon) DB 연결 성공!');
  release();
});

// 기본 접속 테스트 API
app.get('/', (req, res) => {
  res.send('백엔드 서버가 정상적으로 작동 중입니다!');
});

app.get('/api/products', async (req, res) => {
  try {
    // 1. DB에서 products 테이블의 모든 데이터를 아이디 순서대로 가져와라!
    const result = await pool.query('SELECT * FROM products ORDER BY id ASC');
    
    // 2. DB의 이름(detail_images)을 리액트에서 쓰던 이름(detailImages)으로 살짝 바꿔서 보내주기
    const products = result.rows.map(row => ({
      ...row,
      detailImages: row.detail_images 
    }));

    // 3. 변환된 데이터를 프론트엔드로 쏴주기!
    res.json(products);
  } catch (err) {
    console.error('데이터 가져오기 실패:', err);
    res.status(500).json({ error: '서버 에러가 발생했습니다.' });
  }
});

// 🔍 제품 검색 API (수정됨!)
app.get('/api/products/search', async (req, res) => {
    const { q } = req.query;

    try {
        if (!q) {
            return res.status(200).json([]);
        }

        // 🚨 수정된 부분: 고객님 DB에 실제로 존재하는 name 과 category 컬럼에서만 검색합니다!
        const query = `
            SELECT * FROM products 
            WHERE name ILIKE $1 OR category ILIKE $1
        `;
        const values = [`%${q}%`];
        
        const result = await pool.query(query, values);

        res.status(200).json(result.rows);

    } catch (error) {
        console.error('검색 에러:', error);
        res.status(500).json({ error: '상품 검색 중 서버 에러가 발생했습니다.' });
    }
});


app.get('/api/products/:id', async (req, res) => {
  try {
    // 1. 주소창에서 상품 아이디(id)를 빼옵니다. (예: /api/products/01 이면 '01'을 가져옴)
    const { id } = req.params;

    // 2. DB에서 아이디가 일치하는 상품 딱 1개만 찾아옵니다!
    // ($1은 안전하게 데이터를 찾기 위한 비밀번호 같은 역할입니다)
    const result = await pool.query('SELECT * FROM products WHERE id = $1', [id]);

    // 만약 없는 아이디를 검색했다면 에러 메시지를 보냅니다.
    if (result.rows.length === 0) {
      return res.status(404).json({ error: '상품을 찾을 수 없습니다.' });
    }

    // 3. 리액트에서 쓰기 편하게 이름(detail_images -> detailImages)을 바꿔줍니다.
    const product = {
      ...result.rows[0],
      detailImages: result.rows[0].detail_images
    };

    // 4. 찾은 1개의 상품 데이터를 프론트엔드로 쏴주기!
    res.json(product);
  } catch (err) {
    console.error('상세 데이터 가져오기 실패:', err);
    res.status(500).json({ error: '서버 에러가 발생했습니다.' });
  }
});

// 🛒 주문(Checkout) 정보 DB에 저장하기 API
app.post('/api/orders', async (req, res) => {
    // 🚨 프론트에서 보내주는 user_email을 추가로 받습니다!
    const { total_price, order_items, user_email } = req.body;

    try {
        if (!order_items || order_items.length === 0) {
            return res.status(400).json({ error: '장바구니가 비어있습니다.' });
        }

        // 🚨 user_email도 DB에 같이 저장합니다.
        const query = `
            INSERT INTO orders (total_price, order_items, user_email, status)
            VALUES ($1, $2, $3, '결제완료')
            RETURNING id
        `;
        const values = [total_price, JSON.stringify(order_items), user_email || '비회원'];
        
        const result = await pool.query(query, values);
        res.status(200).json({ message: '주문 성공', orderId: result.rows[0].id });

    } catch (error) {
        console.error('주문 처리 에러:', error);
        res.status(500).json({ error: '주문 처리 중 서버 에러가 발생했습니다.' });
    }
});

// 📋 관리자용: 전체 주문 내역 가져오기 API (PostgreSQL 버전으로 완벽 수정!)
app.get('/api/orders', async (req, res) => {
  try {
    // 1. PostgreSQL DB의 orders 테이블에서 전체 데이터를 최신순(created_at DESC)으로 가져옵니다.
    const result = await pool.query('SELECT * FROM orders ORDER BY created_at DESC');
    
    // 2. 리액트(Admin.jsx)가 에러 없이 읽을 수 있도록 데이터 이름표를 살짝 다듬어줍니다.
    const orders = result.rows.map(row => ({
      _id: row.id,                           // 리액트에서 쓰던 _id 이름에 맞춰줌
      createdAt: row.created_at,             // DB의 created_at을 createdAt으로 변경
      user_email: row.user_email,
      total_price: row.total_price,
      // 문자열로 저장된 상품 배열을 리액트가 읽을 수 있는 진짜 배열로 변환
      order_items: typeof row.order_items === 'string' ? JSON.parse(row.order_items) : row.order_items
    }));

    // 3. 에러 없이 예쁘게 포장된 배열 데이터를 프론트엔드로 쏴줍니다!
    res.json(orders);
  } catch (error) {
    console.error('주문 내역 조회 에러:', error);
    res.status(500).json({ message: '서버 에러가 발생했습니다.' });
  }
});

app.get('/api/orders/:email', async (req, res) => {
    const { email } = req.params;

    try {
        // 해당 이메일의 주문 내역을 최신순(내림차순)으로 가져옵니다.
        const query = `
            SELECT * FROM orders 
            WHERE user_email = $1 
            ORDER BY created_at DESC
        `;
        const result = await pool.query(query, [email]);
        
        res.status(200).json(result.rows);
    } catch (error) {
        console.error('주문 내역 조회 에러:', error);
        res.status(500).json({ error: '주문 내역을 불러오는 중 에러가 발생했습니다.' });
    }
});

app.post('/api/signup', async (req, res) => {
    const { email, password, name } = req.body;

    try {
        // 1. 이미 가입된 이메일인지 먼저 확인합니다.
        const userCheck = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
        if (userCheck.rows.length > 0) {
            return res.status(400).json({ error: '이미 사용 중인 이메일입니다.' });
        }

        // 2. 비밀번호를 강력하게 암호화합니다! (해싱)
        const saltRounds = 10;
        const hashedPassword = await bcrypt.hash(password, saltRounds);

        // 3. 암호화된 비밀번호와 정보를 DB에 저장합니다.
        const query = `
            INSERT INTO users (email, password, name) 
            VALUES ($1, $2, $3) RETURNING id, email, name;
        `;
        const values = [email, hashedPassword, name];
        const result = await pool.query(query, values);

        // 4. 프론트엔드에 성공 메시지 보내기
        res.status(201).json({ 
            message: '회원가입이 성공적으로 완료되었습니다!',
            user: result.rows[0] 
        });

    } catch (error) {
        console.error('회원가입 에러:', error);
        res.status(500).json({ error: '회원가입 처리 중 서버 에러가 발생했습니다.' });
    }
});

app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;

    try {
        // 1. DB에서 해당 이메일을 가진 유저가 있는지 찾습니다.
        const userResult = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
        
        if (userResult.rows.length === 0) {
            return res.status(400).json({ error: '가입되지 않은 이메일입니다.' });
        }

        const user = userResult.rows[0];

        // 2. 비밀번호가 맞는지 확인합니다. (암호화된 비밀번호와 비교)
        const isMatch = await bcrypt.compare(password, user.password);
        
        if (!isMatch) {
            return res.status(400).json({ error: '비밀번호가 일치하지 않습니다.' });
        }

        // 3. 로그인 성공! 프론트엔드에 유저 정보를 보냅니다. (비밀번호는 빼고 안전한 정보만!)
        res.status(200).json({
            message: '로그인 성공!',
            user: { 
                id: user.id, 
                name: user.name, 
                email: user.email 
            }
        });

    } catch (error) {
        console.error('로그인 에러:', error);
        res.status(500).json({ error: '로그인 처리 중 서버 에러가 발생했습니다.' });
    }
});

// 서버 실행
app.listen(port, () => {
  console.log(`🚀 서버가 http://localhost:${port} 에서 실행 중입니다.`);
});