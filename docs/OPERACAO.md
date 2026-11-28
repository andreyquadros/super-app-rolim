# Operação do dia a dia

Tudo abaixo é feito pelo painel (`/painel`) ou pelo console do Firebase — sem acesso a servidor.

## Pessoas e acessos

| Tarefa | Como |
| --- | --- |
| Liberar um servidor | A pessoa cria a conta no app e **confirma o e-mail** (link enviado no cadastro; Perfil → Reenviar e-mail) → o administrador abre Painel → **Equipe e acessos** → Adicionar → busca por CPF ou e-mail → perfil *Servidor* + unidades que atende |
| Liberar uma farmácia ou funerária | Mesmo caminho com o perfil *Responsável por plantão*; depois, em **Unidades e plantões**, inclua a pessoa como responsável pelo estabelecimento. Ela atualiza "aberta/de plantão" em **Meus plantões** (ligar o plantão também marca "aberta"; dá para **Desfazer** por 5 segundos) |
| Cadastrar uma unidade | Painel → **Unidades e plantões** → Nova unidade → **CEP** (opcional: confere a cidade; Rolim de Moura tem só o 76940-000) → **rua e número** (vale "Av. Curitiba 4447", com ou sem vírgula, ou colar o endereço inteiro: o app separa tipo, rua, número e bairro) → ao sair do campo, o mapa marca sozinho, em geral no meio da rua: **arraste o marcador até a porta**. Se aparecer "o nome mais parecido é …", o mapa achou uma rua parecida: confira o nome. Estando no local, use **Usar minha localização**. O marcador posto à mão não é movido pela busca (aparece **Levar o marcador para este endereço**). Se o marcador se mexer na hora de salvar, o app pede para conferir e tocar em **Salvar** de novo. Sem internet, a unidade fica guardada no aparelho e é enviada quando a conexão voltar |
| Plantão desatualizado | Depois de 24 h sem atualização, o app avisa a população ("Confirme por telefone") e o painel mostra **Continua de plantão** para o responsável confirmar com um toque |
| Retirar acesso | Equipe e acessos → abrir a pessoa → desmarcar **Acesso ativo** |
| Quem pode mexer na equipe | Somente **administradores**. Servidores atendem, mas não concedem acessos |
| Cidadão esqueceu a senha | Tela de login → "Esqueci minha senha" |
| Cidadão quer ver a apresentação de novo | Perfil → **Ver a apresentação de novo** (ela aparece sozinha só nos primeiros acessos) |
| Letras pequenas / tela escura | Perfil → **Tamanho do texto** (Normal, Grande, Muito grande) e **Aparência** (Automático, Claro, Escuro) |
| Entrou com Google e o app diz que o CPF já está ligado a outra conta | Costuma ser a mesma pessoa, que antes criou conta com e-mail e senha. Na tela, **Entrar com a outra conta**; depois, Perfil → **Usar também o Google para entrar**. Se aquele Google já tinha entrado no app sem cadastro, o app oferece **Apagar e usar o Google aqui** (só apaga entrada sem CPF). Nada a fazer no console |
| CPF usado por outra pessoa | Console → Firestore → `cpfs` → apague o documento com o CPF; a pessoa correta completa o cadastro |
| Pedido de exclusão de dados (LGPD) | A própria pessoa usa **Perfil → Excluir minha conta**; ou o admin apaga o usuário em Authentication (os dados pessoais são removidos automaticamente) |

## Atendimento

- **Zeladoria/Ouvidoria:** abra a solicitação, escreva a *resposta ao cidadão* (vai para o app e o e-mail) e, se quiser, uma *observação interna*. O fluxo não volta etapas.
- **Secretarias:** cada secretaria é uma *unidade pública* (Painel → Unidades e plantões) e o servidor é vinculado a ela em Equipe e acessos. No *Problema na rua* o cidadão pode escolher a secretaria (ou outra unidade pública, como na ouvidoria) ou deixar "Não sei"; sem internet, o pedido vai sem secretaria. O app sugere a secretaria pelo tipo do problema quando o nome cadastrado tem estas palavras: animal na rua → "Meio Ambiente", "SEMMADU" ou "Bem-Estar Animal"; ruas e calçadas → "Obras"; iluminação → "Iluminação"; limpeza → "Limpeza" ou "Saneamento"; mato e árvores → "Parques" ou "Jardins"; trânsito → "Trânsito". Na lista, aparecem primeiro (no grupo *Secretarias*) as unidades cujo nome tem "Secretaria" ou uma sigla SEM… em maiúsculas (SEMED, SEMUSA). Pedido **com secretaria** só é respondido pela equipe dela (e pelo administrador); pedido **sem secretaria** pode ser respondido por qualquer servidor. Na zeladoria, o filtro **Que eu atendo** mostra os pedidos das suas secretarias e os sem secretaria.
- **Encaminhar:** no pedido, **Encaminhar para** escolhe outra secretaria (ou unidade, na ouvidoria). O pedido guarda quem encaminhou e quando (aparece no painel) e o motivo fica nas observações internas; o cidadão vê a secretaria nova no app. Na ouvidoria, o *local do atendimento* que o cidadão informou continua aparecendo, com a *unidade responsável* ao lado. Depois de encaminhar, só a secretaria nova responde (e, na ouvidoria, quem encaminhou deixa de ver o pedido se não for da unidade nova).
- **Indeferir** exige justificativa — use para duplicadas ou pedidos fora da competência do município.
- **Comunicados:** crie o rascunho, revise a prévia e clique em **Enviar** — o aviso vai para todos os aparelhos com notificações ativas e fica público no app. Endereços de sites na mensagem (https://… ou www.…) viram links clicáveis na tela de avisos.

## Acompanhamento técnico

| O quê | Onde |
| --- | --- |
| Erros e envios das Functions | Console → Functions → **Registros** |
| E-mails com falha | Firestore → coleção `mail` → campo `delivery.error` |
| Quem mudou unidades e acessos | Firestore → coleção `audit` |
| Uso e custos | Console → Uso e faturamento; alerta de orçamento |
| Comunicado com falha | Painel → Comunicados (status *Falhou* com o motivo; pode reenviar). Envios interrompidos viram *Falhou* sozinhos em até 30 min |
| Cidadão não recebe e-mails | Só enviamos e-mail para endereços **confirmados**; peça para abrir Perfil → Reenviar e-mail |

## Backups

O Firestore tem recuperação até 7 dias com **Point-in-time recovery** (ative em Firestore → Recuperação de desastres) e exportações agendadas:

```bash
gcloud firestore backups schedules create --database='(default)' --recurrence=weekly --day-of-week=SUN --retention=8w --project=superapp-rolim
```

## Atualizar o app

1. Alterações chegam ao GitHub (pull request). O fluxo **CI** roda todos os testes automaticamente.
2. Depois do merge: Actions → **Publicar no Firebase** → Run workflow.
3. Os aparelhos mostram "Há uma nova versão do app" e atualizam com um toque.

Mudou de cidade ou de identidade visual? Ajuste `web/src/config/city.ts`, as cores em `web/src/theme/theme.ts` e o retângulo `inMunicipality` em `firestore.rules`.
