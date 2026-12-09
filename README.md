# ULTRA SNEAKERS — integração inicial
Painel Next.js: login Supabase, verificação de administrador, leitura e edição de produtos, preço, frete e publicação. Usa as tabelas já criadas manualmente. Não execute o schema.sql antigo (referência da versão inicial, incompatível com o banco atual).

No computador, instale Node.js LTS, extraia o ZIP, abra o terminal na pasta admin e execute:

    npm install
    npm run dev

Abra http://localhost:3000 e entre com a conta criada em Authentication > Users. A configuração pública está em admin/.env.local. Não use service_role no navegador.

Ainda não testado contra o servidor nem compilado. Se houver erro de permissão, verificar grants e RLS. Aplicativo mobile continua sendo prévia estática; fotos, estoque, pedidos, cupons, checkout, publicação e testes ainda pendentes. Não publicar produtos sem verificar autenticidade e direitos de imagens.
