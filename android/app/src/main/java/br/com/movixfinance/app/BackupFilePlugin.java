package br.com.movixfinance.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/*
 * Enquanto o seletor de arquivos está aberto, o Capacitor guarda os dados da chamada no estado salvo da tela, que o Android
 * limita a cerca de 1 MB: um backup grande ali fecharia o app. Por isso o conteúdo espera num arquivo temporário privado,
 * e a chamada leva só o nome dele. Assim o backup também é gravado se o Android encerrar o app com o seletor aberto.
 */
@CapacitorPlugin(name = "BackupFile")
public class BackupFilePlugin extends Plugin {

    private static final String PREFIXO = "backup-pendente-";
    private static final String TIPO_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    private static final long VALIDADE_MS = 24L * 60 * 60 * 1000;

    @PluginMethod
    public void save(PluginCall call) {
        String fileName = call.getString("fileName");
        String content = call.getString("content");

        if (fileName == null || fileName.trim().isEmpty()) {
            call.reject("Nome do arquivo não informado.");
            return;
        }

        if (content == null) {
            call.reject("Conteúdo do backup não informado.");
            return;
        }

        File temporario = null;

        try {
            apagarAbandonados();
            temporario = File.createTempFile(PREFIXO, ".json", getContext().getFilesDir());

            try (OutputStream output = new FileOutputStream(temporario)) {
                // planilha do Excel: os bytes chegam em base64; backup e CSV são texto
                output.write("base64".equals(call.getString("encoding")) ? Base64.decode(content, Base64.DEFAULT) : content.getBytes(StandardCharsets.UTF_8));
            }
        } catch (IOException | IllegalArgumentException error) {
            apagar(temporario);
            call.reject("Não foi possível preparar o backup: " + error.getMessage());
            return;
        }

        call.getData().remove("content");
        call.getData().put("temporario", temporario.getName());

        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        // planilha (CSV ou Excel) ou backup (JSON): qualquer outro tipo é tratado como backup
        String tipo = call.getString("mimeType");
        intent.setType("text/csv".equals(tipo) || TIPO_XLSX.equals(tipo) ? tipo : "application/json");
        intent.putExtra(Intent.EXTRA_TITLE, fileName);

        startActivityForResult(call, intent, "handleSaveResult");
    }

    @ActivityCallback
    private void handleSaveResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }

        String nome = call.getString("temporario");
        File temporario = nome == null ? null : new File(getContext().getFilesDir(), nome);

        try {
            concluir(call, result, temporario);
        } finally {
            apagar(temporario);
        }
    }

    private void concluir(PluginCall call, ActivityResult result, File temporario) {
        if (result == null || result.getResultCode() != Activity.RESULT_OK) {
            JSObject response = new JSObject();
            response.put("saved", false);
            response.put("cancelled", true);
            call.resolve(response);
            return;
        }

        Intent data = result.getData();
        Uri uri = data != null ? data.getData() : null;

        if (uri == null) {
            call.reject("O Android não retornou o destino do arquivo.");
            return;
        }

        try {
            if (temporario == null || !temporario.isFile()) {
                throw new IOException("conteúdo não disponível");
            }

            copiar(temporario, uri);
        } catch (Exception error) {
            call.reject("Erro ao gravar o backup: " + error.getMessage());
            return;
        }

        JSObject response = new JSObject();
        response.put("saved", true);
        call.resolve(response);
    }

    // "wt": se o usuário escolher um arquivo que já existe, o conteúdo antigo não sobra no fim
    private void copiar(File origem, Uri destino) throws IOException {
        try (
            InputStream input = new FileInputStream(origem);
            OutputStream output = getContext().getContentResolver().openOutputStream(destino, "wt")
        ) {
            if (output == null) {
                throw new IOException("não foi possível abrir o arquivo");
            }

            byte[] bloco = new byte[64 * 1024];
            int lidos;

            while ((lidos = input.read(bloco)) != -1) {
                output.write(bloco, 0, lidos);
            }

            output.flush();
        }
    }

    private void apagarAbandonados() {
        File[] arquivos = getContext().getFilesDir().listFiles((dir, nome) -> nome.startsWith(PREFIXO));

        if (arquivos == null) {
            return;
        }

        for (File arquivo : arquivos) {
            if (System.currentTimeMillis() - arquivo.lastModified() > VALIDADE_MS) {
                apagar(arquivo);
            }
        }
    }

    private static void apagar(File arquivo) {
        if (arquivo != null) {
            arquivo.delete();
        }
    }
}
