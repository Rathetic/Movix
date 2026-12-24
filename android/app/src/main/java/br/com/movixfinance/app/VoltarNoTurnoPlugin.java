package br.com.movixfinance.app;

import android.os.Build;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/*
 * Botão (ou gesto) voltar. A página recebe o aviso quando tem o que fazer com ele: fechar uma janela, ir para a tela inicial ou, com
 * turno aberto, perguntar antes de sair (sair pode parar o serviço de GPS). Sem nada disso, o Android segue o próprio caminho.
 * Até o Android 11 esse caminho fecharia a tela e apagaria o que está digitado; ali o app vai para segundo plano, como do 12 em diante.
 */
@CapacitorPlugin(name = "VoltarNoTurno")
public class VoltarNoTurnoPlugin extends Plugin {

    private static final boolean ANDROID_ANTIGO = Build.VERSION.SDK_INT < Build.VERSION_CODES.S;
    private boolean pedidoPelaPagina = false;

    private final OnBackPressedCallback aoVoltar = new OnBackPressedCallback(false) {
        @Override
        public void handleOnBackPressed() {
            // página sem ouvinte (recarregando, por exemplo): não prende o usuário no app
            if (pedidoPelaPagina && hasListeners("voltar")) {
                notifyListeners("voltar", new JSObject());
            } else {
                seguirCaminhoDoAndroid();
            }
        }
    };

    @Override
    public void load() {
        getActivity().getOnBackPressedDispatcher().addCallback(getActivity(), aoVoltar);
        aoVoltar.setEnabled(ANDROID_ANTIGO);
    }

    @PluginMethod
    public void proteger(PluginCall call) {
        boolean ativo = Boolean.TRUE.equals(call.getBoolean("ativo", false));

        getActivity().runOnUiThread(() -> {
            pedidoPelaPagina = ativo;
            aoVoltar.setEnabled(ativo || ANDROID_ANTIGO);
            call.resolve();
        });
    }

    @PluginMethod
    public void sair(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            call.resolve();
            seguirCaminhoDoAndroid();
        });
    }

    private void seguirCaminhoDoAndroid() {
        if (ANDROID_ANTIGO) {
            getActivity().moveTaskToBack(true);
            return;
        }
        aoVoltar.setEnabled(false);
        getActivity().getOnBackPressedDispatcher().onBackPressed();
        aoVoltar.setEnabled(pedidoPelaPagina);
    }
}
