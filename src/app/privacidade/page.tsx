import type { Metadata } from "next";
import { LegalPage } from "@/components/legal";

export const metadata: Metadata = { title: "Política de Privacidade" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Política de Privacidade" updated="[data]">
      <section>
        <h2>1. Quem somos (controlador)</h2>
        <p>LOW UNITY JTA, [razão social e CNPJ/CPF]. Encarregado de dados (DPO) e canal para pedidos de titulares: [e-mail do encarregado].</p>
      </section>
      <section>
        <h2>2. Dados que tratamos</h2>
        <ul>
          <li>Identificação e contato: nome, e-mail, telefone e CPF (cadastro e identificação do aluno).</li>
          <li>Formulários de entrada: data de nascimento, sexo, profissão, endereço, RG, contato de emergência, plano escolhido, equipamentos disponíveis, foto de perfil (opcional) e, para menores, dados do responsável legal.</li>
          <li>Dados de treino: treinos, cargas, repetições e histórico de execuções.</li>
          <li>Dados de evolução: peso, medidas corporais e fotos de evolução. Podem revelar informações de saúde, que a LGPD classifica como dados sensíveis.</li>
          <li>Dados financeiros: planos, mensalidades e registros de pagamento. Não armazenamos dados de cartão.</li>
          <li>Dados de acesso: registros de login e de ações na plataforma (quem fez o quê e quando), para segurança e auditoria.</li>
        </ul>
      </section>
      <section>
        <h2>3. Para que usamos e em qual base legal</h2>
        <ul>
          <li>Prestar a consultoria de treino e gerir seu acesso: execução de contrato (art. 7º, V, LGPD).</li>
          <li>Cobrança e registros financeiros: execução de contrato e obrigação legal ou regulatória.</li>
          <li>Dados de saúde, medidas e fotos de evolução: consentimento específico (art. 11, I), dado ao aceitar esta política e ao enviar cada foto. Você pode revogá-lo a qualquer momento.</li>
          <li>Segurança, prevenção a fraudes e auditoria: legítimo interesse (art. 7º, IX).</li>
        </ul>
      </section>
      <section>
        <h2>4. Quem acessa seus dados</h2>
        <p>Você, os administradores e o seu personal responsável acessam seus dados, formulários e fotos (alunos ainda sem responsável definido são atendidos por toda a equipe). Os demais personal trainers veem apenas nome, foto de perfil, plano, situação do cadastro e responsável (e o telefone enquanto o cadastro aguarda confirmação). As fotos ficam em área privada, sem endereço público, e cada visualização pela equipe é registrada. Não vendemos dados. Operadores de infraestrutura (hospedagem e armazenamento): [listar fornecedores e país de tratamento].</p>
      </section>
      <section>
        <h2>5. Por quanto tempo guardamos</h2>
        <p>Enquanto sua conta estiver ativa e, depois, pelo prazo necessário para obrigações legais e para defesa em processos: [definir prazos, por exemplo registros financeiros por 5 anos]. Fotos e medidas são excluídas a pedido.</p>
      </section>
      <section>
        <h2>6. Seus direitos (art. 18, LGPD)</h2>
        <p>Você pode pedir confirmação do tratamento, acesso, correção, anonimização ou eliminação, portabilidade, informação sobre compartilhamento e revogação do consentimento. Basta enviar o pedido ao canal do item 1. Você também pode apagar suas próprias fotos de evolução dentro do aplicativo.</p>
      </section>
      <section>
        <h2>7. Segurança</h2>
        <p>Senhas armazenadas com hash (bcrypt), conexão criptografada (HTTPS), controle de acesso por perfil, limitação de tentativas de login e registro de atividades. Nenhum sistema é infalível; em caso de incidente com risco relevante, comunicaremos você e a ANPD nos termos da lei.</p>
      </section>
      <section>
        <h2>8. Cookies</h2>
        <p>Usamos apenas um cookie estritamente necessário de sessão (login). Não usamos cookies de publicidade ou rastreamento.</p>
      </section>
      <section>
        <h2>9. Alterações</h2>
        <p>Podemos atualizar esta política; a data no topo indica a versão vigente.</p>
      </section>
    </LegalPage>
  );
}
