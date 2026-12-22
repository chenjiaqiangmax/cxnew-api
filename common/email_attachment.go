package common

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/textproto"
	"strings"
)

// EmailAttachment describes one file attached to an outgoing email.
// ContentType is a MIME type such as application/pdf; empty falls back to
// application/octet-stream. FileName is the name the recipient sees.
type EmailAttachment struct {
	FileName    string
	ContentType string
	Data        []byte
}

func sanitizeEmailAttachmentFileName(name string) string {
	name = strings.TrimSpace(strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return -1
		}
		return r
	}, name))
	if name == "" {
		return "attachment"
	}
	return name
}

func writeBase64Lines(w io.Writer, data []byte) {
	encoded := base64.StdEncoding.EncodeToString(data)
	for len(encoded) > 76 {
		_, _ = io.WriteString(w, encoded[:76])
		_, _ = io.WriteString(w, "\r\n")
		encoded = encoded[76:]
	}
	if len(encoded) > 0 {
		_, _ = io.WriteString(w, encoded)
		_, _ = io.WriteString(w, "\r\n")
	}
}

// buildEmailMessage renders an RFC 5322 message. Without attachments it keeps
// the original single-part text/html layout; with attachments it emits a
// multipart/mixed message so the HTML body and files travel together.
func buildEmailMessage(receiver, fromName, fromAddress, encodedSubject, date, messageID, content string, attachments []EmailAttachment) []byte {
	if len(attachments) == 0 {
		return []byte(fmt.Sprintf("To: %s\r\n"+
			"From: %s <%s>\r\n"+
			"Subject: %s\r\n"+
			"Date: %s\r\n"+
			"Message-ID: %s\r\n"+ // 添加 Message-ID 头
			"Content-Type: text/html; charset=UTF-8\r\n\r\n%s\r\n",
			receiver, fromName, fromAddress, encodedSubject, date, messageID, content))
	}

	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	textHeader := textproto.MIMEHeader{}
	textHeader.Set("Content-Type", "text/html; charset=UTF-8")
	if part, err := writer.CreatePart(textHeader); err == nil {
		_, _ = io.WriteString(part, content)
	}
	for _, attachment := range attachments {
		filename := sanitizeEmailAttachmentFileName(attachment.FileName)
		contentType := attachment.ContentType
		if contentType == "" {
			contentType = "application/octet-stream"
		}
		header := textproto.MIMEHeader{}
		header.Set("Content-Type", mime.FormatMediaType(contentType, map[string]string{"name": filename}))
		header.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": filename}))
		header.Set("Content-Transfer-Encoding", "base64")
		part, err := writer.CreatePart(header)
		if err != nil {
			continue
		}
		writeBase64Lines(part, attachment.Data)
	}
	_ = writer.Close()

	var message bytes.Buffer
	fmt.Fprintf(&message, "To: %s\r\n"+
		"From: %s <%s>\r\n"+
		"Subject: %s\r\n"+
		"Date: %s\r\n"+
		"Message-ID: %s\r\n"+
		"MIME-Version: 1.0\r\n"+
		"Content-Type: multipart/mixed; boundary=\"%s\"\r\n\r\n",
		receiver, fromName, fromAddress, encodedSubject, date, messageID, writer.Boundary())
	message.Write(body.Bytes())
	return message.Bytes()
}

// SendEmailWithAttachments sends an HTML email with the given files attached.
// With no attachments it behaves exactly like SendEmail.
func SendEmailWithAttachments(subject, receiver, content string, attachments []EmailAttachment) error {
	return sendEmail(subject, receiver, content, attachments)
}
