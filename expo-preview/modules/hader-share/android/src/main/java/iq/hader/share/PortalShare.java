package iq.hader.share;

import android.content.Intent;

final class PortalShare {
    static Intent chooser() {
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_TEXT, "https://iivestro.github.io/-/");
        return Intent.createChooser(send, null);
    }
}
