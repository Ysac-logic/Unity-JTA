import type { Metadata } from "next";
import { LegalPage } from "@/components/legal";

export const metadata: Metadata = { title: "Termos de Uso" };

export default function TermsPage() {
  return (
    <LegalPage title="Termos de Uso" updated="[data]">
      <section>
        <h2>1. Serviço</h2>
        <p>A LOW UNITY JTA, [razão social e CNPJ/CPF], oferece consultoria de treino online por meio desta plataforma: prescrição de treinos, acompanhamento de evolução e comunicação com a equipe.</p>
      </section>
      <section>
        <h2>2. Conta</h2>
        <p>O acesso é pessoal e intransferível. Após o cadastro, você preenche os formulários de entrada e um personal confirma o seu acompanhamento. Você é responsável por manter sua senha em sigilo e por informar dados verdadeiros. Contas podem ser suspensas em caso de uso indevido.</p>
      </section>
      <section>
        <h2>3. Saúde e responsabilidade</h2>
        <p>O treino não substitui avaliação médica. Antes de começar, consulte um profissional de saúde, principalmente se tiver condição pré-existente, e interrompa a atividade em caso de dor ou mal-estar. Os resultados dependem de fatores individuais e não são garantidos.</p>
      </section>
      <section>
        <h2>4. Preços, cobrança e cancelamento</h2>
        <p>Valores, periodicidade e formas de pagamento são informados antes da contratação e aparecem na área financeira do aluno. Cancelamento: [descrever prazo e como solicitar]. Arrependimento em contratações a distância: em até 7 dias da contratação, nos termos do art. 49 do Código de Defesa do Consumidor. Reembolso: [descrever política].</p>
      </section>
      <section>
        <h2>5. Conteúdo enviado por você</h2>
        <p>Fotos e medidas que você envia são usadas apenas para acompanhar sua evolução, conforme a Política de Privacidade. Você declara ter o direito de enviá-las.</p>
      </section>
      <section>
        <h2>6. Propriedade intelectual</h2>
        <p>Treinos, textos, marca e conteúdos da plataforma pertencem à LOW UNITY JTA ou aos respectivos licenciantes e não podem ser copiados ou revendidos sem autorização. Imagens de exercícios de terceiros são usadas conforme as licenças aplicáveis: [confirmar licença do catálogo de exercícios].</p>
      </section>
      <section>
        <h2>7. Contato e foro</h2>
        <p>Dúvidas e reclamações: [e-mail/WhatsApp de atendimento]. Foro: [comarca], sem prejuízo dos direitos do consumidor.</p>
      </section>
    </LegalPage>
  );
}
